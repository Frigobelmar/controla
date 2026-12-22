-- ============================================================================
-- Agente do WhatsApp (UazAPI) — rode UMA vez no Supabase (SQL Editor > New query > colar tudo > Run).
-- Pré-requisitos: admin_schema.sql e admin_extras.sql já rodados (usa a função is_admin()).
--
--  1) config_whatsapp  : webhook/endpoint de envio + token da instância UazAPI + segredo do webhook de entrada
--  2) whatsapp_mensagens: memória da conversa (o agente lembra do que foi dito e do aviso de lançamento enviado)
--  3) whatsapp_usuarios : liga a segurança (RLS), número único por conta e opção de receber avisos
--
-- Segurança:
--  * config_whatsapp e whatsapp_mensagens: RLS ligado, SEM políticas, sem acesso para anon/authenticated;
--  * o token da UazAPI NUNCA volta inteiro para o navegador (o painel recebe só os 4 últimos caracteres);
--  * quem lê o token inteiro é só o servidor (service_role), pela função whatsapp_config_servidor.
-- ============================================================================

-- 1) Configuração do WhatsApp (uma linha só) ----------------------------------------
create table if not exists public.config_whatsapp (
  id                    int primary key default 1 check (id = 1),
  url_envio             text,                 -- endpoint que envia mensagens (ex.: https://servidor.uazapi.com/send/text)
  token                 text,                 -- token da instância (enviado no cabeçalho "token")
  segredo               text not null default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ativo                 boolean not null default true,
  notificar_lancamentos boolean not null default true,
  atualizado_em         timestamptz not null default now()
);
-- ID da caixa de entrada (inbox) do provedor no formato novo (orkesio.com/docs). Vazio = formato antigo (UazAPI).
alter table public.config_whatsapp add column if not exists inbox_id text;
alter table public.config_whatsapp enable row level security;
revoke all on table public.config_whatsapp from anon, authenticated;
insert into public.config_whatsapp (id) values (1) on conflict (id) do nothing;

-- painel: lê a configuração SEM expor o token inteiro (o segredo do webhook de entrada o admin precisa copiar)
drop function if exists public.admin_whatsapp_config();
create or replace function public.admin_whatsapp_config()
returns table (
  url_envio text, token_configurado boolean, token_final text,
  segredo text, ativo boolean, notificar_lancamentos boolean, atualizado_em timestamptz, inbox_id text
)
language plpgsql stable security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  return query
  select c.url_envio, coalesce(c.token, '') <> '', right(coalesce(c.token, ''), 4),
         c.segredo, c.ativo, c.notificar_lancamentos, c.atualizado_em, c.inbox_id
  from public.config_whatsapp c where c.id = 1;
end;
$$;

-- painel: salva. Token vazio/nulo = mantém o atual. p_remover_token apaga. p_gerar_segredo troca o segredo do webhook de entrada.
drop function if exists public.admin_whatsapp_salvar(text, text, boolean, boolean, boolean, boolean);
create or replace function public.admin_whatsapp_salvar(
  p_url text,
  p_token text default null,
  p_ativo boolean default true,
  p_notificar boolean default true,
  p_gerar_segredo boolean default false,
  p_remover_token boolean default false,
  p_inbox_id text default null
)
returns void
language plpgsql security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if nullif(trim(p_url), '') is not null and trim(p_url) !~* '^https?://' then
    raise exception 'a URL do webhook deve começar com http:// ou https://';
  end if;

  insert into public.config_whatsapp (id) values (1) on conflict (id) do nothing;

  update public.config_whatsapp set
    url_envio             = nullif(trim(p_url), ''),
    token                 = case when p_remover_token then null
                                 when nullif(trim(p_token), '') is not null then trim(p_token)
                                 else token end,
    segredo               = case when p_gerar_segredo
                                 then replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
                                 else segredo end,
    inbox_id              = nullif(trim(p_inbox_id), ''),
    ativo                 = coalesce(p_ativo, true),
    notificar_lancamentos = coalesce(p_notificar, true),
    atualizado_em         = now()
  where id = 1;
end;
$$;

-- servidor (api/whatsapp.js): token inteiro + segredo. Só o service_role executa — nunca o navegador.
create or replace function public.whatsapp_config_servidor()
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'url_envio', c.url_envio, 'token', c.token, 'segredo', c.segredo, 'inbox_id', c.inbox_id,
    'ativo', c.ativo, 'notificar_lancamentos', c.notificar_lancamentos)
  from public.config_whatsapp c where c.id = 1;
$$;

revoke all on function public.admin_whatsapp_config()                                              from public, anon, authenticated;
revoke all on function public.admin_whatsapp_salvar(text, text, boolean, boolean, boolean, boolean, text) from public, anon, authenticated;
revoke all on function public.whatsapp_config_servidor()                                           from public, anon, authenticated;
grant execute on function public.admin_whatsapp_config()                                           to authenticated;
grant execute on function public.admin_whatsapp_salvar(text, text, boolean, boolean, boolean, boolean, text) to authenticated;
grant execute on function public.whatsapp_config_servidor()                                        to service_role;

-- 2) Memória da conversa ------------------------------------------------------------
create table if not exists public.whatsapp_mensagens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  msg_id     text,                                  -- id da mensagem na UazAPI (evita processar a mesma duas vezes)
  created_at timestamptz not null default now()
);
create index if not exists idx_whatsapp_mensagens_user on public.whatsapp_mensagens (user_id, created_at desc);
create unique index if not exists uq_whatsapp_mensagens_msg on public.whatsapp_mensagens (msg_id) where msg_id is not null;
alter table public.whatsapp_mensagens enable row level security;
revoke all on table public.whatsapp_mensagens from anon, authenticated;
grant all on table public.whatsapp_mensagens to service_role;
grant all on table public.config_whatsapp   to service_role;

-- 3) whatsapp_usuarios: segurança e avisos --------------------------------------------
-- O WhatsApp conversa com a conta ligada ao número; sem RLS qualquer pessoa logada poderia apontar o próprio
-- número para a conta de outra. Agora cada usuário só enxerga/altera a própria linha.
alter table if exists public.whatsapp_usuarios add column if not exists notificar boolean not null default true;
alter table if exists public.whatsapp_usuarios enable row level security;
drop policy if exists "whatsapp_usuarios_dono" on public.whatsapp_usuarios;
create policy "whatsapp_usuarios_dono" on public.whatsapp_usuarios
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- um número só pode estar ligado a uma conta (se já houver duplicados, o índice é pulado: corrija e rode de novo)
do $$
begin
  create unique index if not exists uq_whatsapp_usuarios_phone on public.whatsapp_usuarios (phone);
exception when others then
  raise notice 'Índice único de phone não criado (há números repetidos em whatsapp_usuarios): %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
