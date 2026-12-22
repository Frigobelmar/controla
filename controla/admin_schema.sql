-- ============================================================================
-- Administração do Controla+ (acompanhar usuários: quem está em dia e quem está rodando)
-- Rode UMA vez no Supabase: SQL Editor > New query > colar tudo > Run.
-- Só cria tabelas/funções novas; não altera nenhuma tabela existente.
--
-- Como funciona a segurança:
--  * as tabelas novas ficam com RLS ligado e SEM políticas: ninguém as acessa direto;
--  * tudo passa por funções "security definer" que checam, no banco, se quem chama é administrador;
--  * a senha (senha_hash) de configuracao_dono NUNCA sai nessas funções.
-- ============================================================================

-- 1) Administradores (ligados à CONTA, por id — não por e-mail digitado) ---------
create table if not exists public.administradores (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.administradores enable row level security;

-- 2) Último acesso de cada usuário (o app registra ao abrir) ---------------------
create table if not exists public.atividade_usuarios (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  primeiro_acesso timestamptz not null default now(),
  ultimo_acesso   timestamptz not null default now(),
  acessos         int not null default 1
);
alter table public.atividade_usuarios enable row level security;

-- 3) Funções ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public, auth
as $$
  select exists (select 1 from public.administradores a where a.user_id = auth.uid());
$$;

-- chamada pelo app a cada abertura: registra o acesso e devolve o status de liberação do usuário
create or replace function public.registrar_acesso()
returns text
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_email  text;
  v_status text;
begin
  if auth.uid() is null then
    return null;
  end if;

  insert into public.atividade_usuarios (user_id) values (auth.uid())
  on conflict (user_id) do update
    set ultimo_acesso = now(), acessos = public.atividade_usuarios.acessos + 1;

  select email into v_email from auth.users where id = auth.uid();
  select upper(c.status) into v_status
  from public.configuracao_dono c
  where lower(c.email) = lower(v_email)
  limit 1;

  return v_status;
end;
$$;

-- lista de usuários com status e atividade (somente administradores)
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
    (select count(*) from public.transacoes_financeiras t where t.user_id = u.id and t.data_criacao >= now() - interval '30 days'),
    (select max(t.data_criacao)::timestamptz from public.transacoes_financeiras t where t.user_id = u.id),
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

-- liberar / bloquear / deixar pendente (somente administradores; não mexe em outro administrador)
create or replace function public.admin_definir_status(p_user_id uuid, p_status text)
returns text
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_status text := upper(trim(p_status));
  v_email  text;
  v_nome   text;
  v_linhas int;
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if v_status not in ('LIBERADO', 'BLOQUEADO', 'PENDENTE') then
    raise exception 'status inválido: %', p_status;
  end if;
  if exists (select 1 from public.administradores where user_id = p_user_id) then
    raise exception 'não é possível alterar o acesso de um administrador';
  end if;

  select email, coalesce(raw_user_meta_data ->> 'full_name', email) into v_email, v_nome
  from auth.users where id = p_user_id;
  if v_email is null then
    raise exception 'usuário não encontrado';
  end if;

  update public.configuracao_dono set status = v_status where lower(email) = lower(v_email);
  get diagnostics v_linhas = row_count;

  if v_linhas = 0 then
    -- usuário sem registro de acesso ainda: cria com o mínimo necessário
    insert into public.configuracao_dono (nome, email, status) values (v_nome, v_email, v_status);
  end if;

  return v_status;
end;
$$;

-- 4) Permissões: só usuários logados chamam (as funções de admin checam is_admin() por dentro) ----
revoke all on function public.is_admin()                          from public, anon;
revoke all on function public.registrar_acesso()                  from public, anon;
revoke all on function public.admin_usuarios()                    from public, anon;
revoke all on function public.admin_definir_status(uuid, text)    from public, anon;
grant execute on function public.is_admin()                       to authenticated;
grant execute on function public.registrar_acesso()               to authenticated;
grant execute on function public.admin_usuarios()                 to authenticated;
grant execute on function public.admin_definir_status(uuid, text) to authenticated;

-- 5) PASSO FINAL — torne a SUA conta administradora ------------------------------
-- Troque SEU-EMAIL-AQUI pelo e-mail com que você entra no Controla+ (a conta precisa já existir)
-- e rode este comando. Se o e-mail não existir, nada é inserido (por segurança).
--
-- insert into public.administradores (user_id)
-- select id from auth.users where lower(email) = lower('SEU-EMAIL-AQUI')
-- on conflict do nothing;

-- 6) Conta de administração já criada (admin@controlamais.net) — rode também:
insert into public.administradores (user_id)
select id from auth.users where lower(email) = 'admin@controlamais.net'
on conflict do nothing;
