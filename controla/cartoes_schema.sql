-- ============================================================================
-- Cartões de crédito e faturas (Controla+)
-- Rode UMA vez no Supabase: SQL Editor > New query > colar tudo > Run.
-- Só cria tabelas novas; não altera nenhuma tabela existente.
-- Diferente das tabelas antigas, estas já nascem com RLS: cada usuário só enxerga os próprios dados.
-- ============================================================================

create extension if not exists pgcrypto;

-- Cartões ---------------------------------------------------------------------
create table if not exists public.cartoes_credito (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  nome            text not null,
  bandeira        text not null default 'MASTERCARD'
                  check (bandeira in ('VISA', 'MASTERCARD', 'ELO', 'AMEX', 'HIPERCARD')),
  banco_nome      text,
  cor_inicio      text not null default '#5b5ff5',
  cor_fim         text not null default '#2a2d9c',
  final_cartao    text check (final_cartao ~ '^[0-9]{4}$'),
  titular         text,
  limite          numeric(12,2) not null default 0 check (limite >= 0),
  dia_fechamento  int not null check (dia_fechamento between 1 and 28),
  dia_vencimento  int not null check (dia_vencimento between 1 and 28),
  ativo           boolean not null default true,
  created_at      timestamptz not null default now()
);

-- Compras (cada parcela é uma linha, já associada à sua fatura) ------------------
create table if not exists public.cartao_compras (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  cartao_id       uuid not null references public.cartoes_credito(id) on delete cascade,
  descricao       text not null,
  valor           numeric(12,2) not null check (valor > 0),
  data_compra     date not null,
  fatura_mes      text not null check (fatura_mes ~ '^[0-9]{4}-[0-9]{2}$'),  -- mês do vencimento da fatura
  categoria_id    text,                                                       -- id da categoria (mesmo tipo-agnóstico das demais tabelas)
  parcela         int not null default 1 check (parcela >= 1),
  total_parcelas  int not null default 1 check (total_parcelas >= 1),
  created_at      timestamptz not null default now()
);
create index if not exists cartao_compras_user_cartao_idx on public.cartao_compras (user_id, cartao_id, fatura_mes);

-- Faturas pagas (a fatura em si é calculada a partir das compras) -----------------
create table if not exists public.cartao_faturas (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  cartao_id       uuid not null references public.cartoes_credito(id) on delete cascade,
  mes             text not null check (mes ~ '^[0-9]{4}-[0-9]{2}$'),
  valor_pago      numeric(12,2) not null default 0,
  pago_em         date not null default current_date,
  transacao_id    text,                                  -- lançamento gerado em transacoes_financeiras
  created_at      timestamptz not null default now(),
  unique (cartao_id, mes)
);

-- Segurança (RLS) ------------------------------------------------------------------
alter table public.cartoes_credito enable row level security;
alter table public.cartao_compras  enable row level security;
alter table public.cartao_faturas  enable row level security;

drop policy if exists "cartoes: dono" on public.cartoes_credito;
create policy "cartoes: dono" on public.cartoes_credito
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "compras: dono" on public.cartao_compras;
create policy "compras: dono" on public.cartao_compras
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "faturas: dono" on public.cartao_faturas;
create policy "faturas: dono" on public.cartao_faturas
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
