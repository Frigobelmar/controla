-- ============================================================================
-- Administração do Controla+ — EXTRAS (rode DEPOIS do admin_schema.sql, uma vez só)
-- Supabase: SQL Editor > New query > colar tudo > Run.
--
--  1) excluir usuários (e todos os dados deles) pela tela de administração;
--  2) cadastrar a chave da IA (Anthropic/Claude ou Google Gemini) e liberar o agente para todos;
--  3) corrige a contagem de "lançamentos em 30 dias" (data_criacao vem vazia no app).
--
-- Segurança:
--  * a tabela das chaves (config_ia) fica com RLS ligado, SEM políticas e sem permissão para anon/authenticated;
--  * a chave inteira NUNCA volta para o navegador: o painel só recebe os 4 últimos caracteres;
--  * quem lê a chave inteira é só o servidor (service_role), pela função agente_config_servidor.
-- ============================================================================

-- 1) Configuração da IA (uma linha só) -------------------------------------------
create table if not exists public.config_ia (
  id               int primary key default 1 check (id = 1),
  provider         text not null default 'anthropic' check (provider in ('anthropic', 'gemini')),
  chave_anthropic  text,
  chave_gemini     text,
  modelo_anthropic text,
  modelo_gemini    text,
  liberado_todos   boolean not null default true,
  atualizado_em    timestamptz not null default now()
);
alter table public.config_ia enable row level security;
revoke all on table public.config_ia from anon, authenticated;
insert into public.config_ia (id) values (1) on conflict (id) do nothing;

-- painel: lê a configuração SEM expor a chave inteira
create or replace function public.admin_ia_config()
returns table (
  provider text, modelo_anthropic text, modelo_gemini text,
  anthropic_configurada boolean, anthropic_final text,
  gemini_configurada boolean, gemini_final text,
  liberado_todos boolean, atualizado_em timestamptz
)
language plpgsql stable security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  return query
  select c.provider, c.modelo_anthropic, c.modelo_gemini,
         coalesce(c.chave_anthropic, '') <> '', right(coalesce(c.chave_anthropic, ''), 4),
         coalesce(c.chave_gemini, '') <> '',    right(coalesce(c.chave_gemini, ''), 4),
         c.liberado_todos, c.atualizado_em
  from public.config_ia c where c.id = 1;
end;
$$;

-- painel: salva. Chave vazia/nula = mantém a que já existe. p_remover = 'anthropic' | 'gemini' apaga a chave.
create or replace function public.admin_ia_salvar(
  p_provider text,
  p_chave_anthropic text default null,
  p_chave_gemini text default null,
  p_modelo_anthropic text default null,
  p_modelo_gemini text default null,
  p_liberado_todos boolean default true,
  p_remover text default null
)
returns void
language plpgsql security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if p_provider not in ('anthropic', 'gemini') then
    raise exception 'provedor inválido: %', p_provider;
  end if;

  insert into public.config_ia (id) values (1) on conflict (id) do nothing;

  update public.config_ia set
    provider         = p_provider,
    chave_anthropic  = case when p_remover = 'anthropic' then null
                            when nullif(trim(p_chave_anthropic), '') is not null then trim(p_chave_anthropic)
                            else chave_anthropic end,
    chave_gemini     = case when p_remover = 'gemini' then null
                            when nullif(trim(p_chave_gemini), '') is not null then trim(p_chave_gemini)
                            else chave_gemini end,
    modelo_anthropic = nullif(trim(p_modelo_anthropic), ''),
    modelo_gemini    = nullif(trim(p_modelo_gemini), ''),
    liberado_todos   = coalesce(p_liberado_todos, true),
    atualizado_em    = now()
  where id = 1;
end;
$$;

-- servidor (api/agente.js): devolve provedor, modelo e a chave INTEIRA + se esse usuário pode usar o agente.
-- Só o service_role executa — nunca o navegador.
create or replace function public.agente_config_servidor(p_user_id uuid)
returns json
language plpgsql stable security definer
set search_path = public, auth
as $$
declare
  c public.config_ia;
  v_outro        text;
  v_chave_outro  text;
  v_modelo_outro text;
begin
  select * into c from public.config_ia where id = 1;
  if not found then
    return json_build_object('provider', null);
  end if;

  -- "plano B": o outro provedor, se também tiver chave cadastrada
  v_outro        := case c.provider when 'gemini' then 'anthropic' else 'gemini' end;
  v_chave_outro  := case v_outro when 'gemini' then c.chave_gemini  else c.chave_anthropic  end;
  v_modelo_outro := case v_outro when 'gemini' then c.modelo_gemini else c.modelo_anthropic end;

  return json_build_object(
    'provider',  c.provider,
    'modelo',    case c.provider when 'gemini' then c.modelo_gemini else c.modelo_anthropic end,
    'chave',     case c.provider when 'gemini' then c.chave_gemini  else c.chave_anthropic  end,
    'pode_usar', c.liberado_todos or exists (select 1 from public.administradores a where a.user_id = p_user_id),
    'alternativa', case when coalesce(v_chave_outro, '') <> ''
                        then json_build_object('provider', v_outro, 'modelo', v_modelo_outro, 'chave', v_chave_outro)
                        else null end
  );
end;
$$;

-- 2) Excluir usuário (e tudo dele) -------------------------------------------------
-- Apaga os dados em todas as tabelas que têm user_id (tentando de novo quando uma chave estrangeira
-- ainda aponta para o registro), depois as linhas por e-mail (liberação/WhatsApp) e por fim a conta.
-- Não exclui administradores nem a própria conta de quem está logado.
create or replace function public.admin_excluir_usuario(p_user_id uuid)
returns text
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_email    text;
  v_pend     text[];
  v_restam   text[];
  v_tabela   text;
  v_passada  int;
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'não é possível excluir a sua própria conta';
  end if;
  if exists (select 1 from public.administradores where user_id = p_user_id) then
    raise exception 'não é possível excluir um administrador';
  end if;

  select email into v_email from auth.users where id = p_user_id;
  if v_email is null then
    raise exception 'usuário não encontrado';
  end if;

  -- itens que dependem de outros (se existirem)
  begin
    delete from public.parcelas where transacao_id::text in (
      select id::text from public.transacoes_financeiras where user_id::text = p_user_id::text);
  exception when undefined_table or undefined_column then null;
  end;
  begin delete from public.cartao_faturas where user_id = p_user_id; exception when undefined_table then null; end;
  begin delete from public.cartao_compras where user_id = p_user_id; exception when undefined_table then null; end;

  -- todas as demais tabelas do schema public com coluna user_id
  select coalesce(array_agg(c.table_name::text), '{}') into v_pend
  from information_schema.columns c
  join information_schema.tables t
    on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
  where c.table_schema = 'public' and c.column_name = 'user_id'
    and c.table_name not in ('administradores', 'config_ia');

  for v_passada in 1..5 loop
    v_restam := '{}';
    foreach v_tabela in array v_pend loop
      begin
        execute format('delete from public.%I where user_id::text = $1', v_tabela) using p_user_id::text;
      exception when foreign_key_violation then
        v_restam := v_restam || v_tabela;
      end;
    end loop;
    v_pend := v_restam;
    exit when coalesce(array_length(v_pend, 1), 0) = 0;
  end loop;

  if coalesce(array_length(v_pend, 1), 0) > 0 then
    raise exception 'não foi possível apagar os dados nas tabelas: %', array_to_string(v_pend, ', ');
  end if;

  begin delete from public.whatsapp_ativados where lower(email) = lower(v_email); exception when undefined_table then null; end;
  begin delete from public.configuracao_dono where lower(email) = lower(v_email); exception when undefined_table then null; end;

  delete from auth.users where id = p_user_id;
  return v_email;
end;
$$;

-- 3) Lista de usuários: "lançamentos em 30 dias" passa a usar a melhor data disponível ------
-- (data_criacao vem vazia nos lançamentos feitos pelo app; usa data_atualizacao e, por fim, o vencimento;
--  datas futuras não contam como atividade)
create or replace function public.admin_usuarios()
returns table (
  user_id uuid, email text, nome text, telefone text,
  cadastro timestamptz, ultimo_login timestamptz, ultimo_acesso timestamptz, acessos int,
  status text,
  lancamentos bigint, lancamentos_30d bigint, ultimo_lancamento timestamptz,
  agendamentos bigint, tarefas bigint, cartoes bigint,
  whatsapp_vinculado boolean, administrador boolean
)
language plpgsql stable security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    u.email::text,
    coalesce(c.nome, u.raw_user_meta_data ->> 'full_name')::text,
    coalesce(c.telefone_whatsapp, u.raw_user_meta_data ->> 'whatsapp')::text,
    u.created_at,
    u.last_sign_in_at,
    a.ultimo_acesso,
    coalesce(a.acessos, 0),
    coalesce(upper(c.status), 'SEM_REGISTRO')::text,
    (select count(*) from public.transacoes_financeiras t where t.user_id = u.id),
    (select count(*) from public.transacoes_financeiras t
      where t.user_id = u.id
        and coalesce(t.data_criacao::timestamptz, t.data_atualizacao::timestamptz, t.data_vencimento::timestamptz)
            between now() - interval '30 days' and now()),
    (select max(coalesce(t.data_criacao::timestamptz, t.data_atualizacao::timestamptz, t.data_vencimento::timestamptz))
       from public.transacoes_financeiras t
      where t.user_id = u.id
        and coalesce(t.data_criacao::timestamptz, t.data_atualizacao::timestamptz, t.data_vencimento::timestamptz) <= now()),
    (select count(*) from public.agendamentos g where g.user_id = u.id),
    (select count(*) from public.tarefas k where k.user_id = u.id),
    (select count(*) from public.cartoes_credito cc where cc.user_id = u.id),
    exists (select 1 from public.whatsapp_ativados w where lower(w.email) = lower(u.email) and lower(w.status) = 'liberado'),
    exists (select 1 from public.administradores ad where ad.user_id = u.id)
  from auth.users u
  left join lateral (
    select d.nome, d.telefone_whatsapp, d.status
    from public.configuracao_dono d
    where lower(d.email) = lower(u.email)
    limit 1
  ) c on true
  left join public.atividade_usuarios a on a.user_id = u.id
  order by coalesce(a.ultimo_acesso, u.last_sign_in_at, u.created_at) desc;
end;
$$;

-- 4) Permissões --------------------------------------------------------------------
revoke all on function public.admin_ia_config()                                                   from public, anon, authenticated;
revoke all on function public.admin_ia_salvar(text, text, text, text, text, boolean, text)        from public, anon, authenticated;
revoke all on function public.admin_excluir_usuario(uuid)                                         from public, anon, authenticated;
revoke all on function public.agente_config_servidor(uuid)                                        from public, anon, authenticated;
revoke all on function public.admin_usuarios()                                                    from public, anon;

grant execute on function public.admin_ia_config()                                                to authenticated;
grant execute on function public.admin_ia_salvar(text, text, text, text, text, boolean, text)     to authenticated;
grant execute on function public.admin_excluir_usuario(uuid)                                      to authenticated;
grant execute on function public.admin_usuarios()                                                 to authenticated;
-- a chave inteira: SÓ o servidor
grant execute on function public.agente_config_servidor(uuid)                                     to service_role;
