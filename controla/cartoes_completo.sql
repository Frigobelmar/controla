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


-- ============================================================================
-- DADOS DE EXEMPLO de cartões para a conta demo (demo@controlamais.net)
-- 3 cartões, 43 parcelas de compras e 6 faturas pagas (com a despesa de pagamento correspondente).
-- Pode rodar de novo sem duplicar: se a conta já tiver cartões, não faz nada.
-- ============================================================================
do $demo$
declare
  v_user uuid;
  v_tx   text;
  r      record;
begin
  select id into v_user from auth.users where email = 'demo@controlamais.net';
  if v_user is null then
    raise exception 'Conta demo@controlamais.net não encontrada em auth.users';
  end if;
  if exists (select 1 from public.cartoes_credito where user_id = v_user) then
    raise notice 'A conta demo já tem cartões; nada a fazer.';
    return;
  end if;

  -- Cartões
  insert into public.cartoes_credito (user_id, nome, banco_nome, bandeira, cor_inicio, cor_fim, final_cartao, titular, limite, dia_fechamento, dia_vencimento)
  select v_user, d.nome, d.banco, d.bandeira, d.ini, d.fim, d.final4, 'DEMO', d.limite, d.fecha, d.vence
  from (values
    ('Nubank Platinum', 'Nubank', 'MASTERCARD', '#8a05be', '#4a0272', '4821', 8000, 12, 19),
    ('Inter Gold', 'Inter', 'MASTERCARD', '#ff7a00', '#c24e00', '1190', 4500, 20, 27),
    ('Itaú Click', 'Itaú', 'VISA', '#ec7000', '#14233f', '7733', 12000, 28, 5)
  ) as d(nome, banco, bandeira, ini, fim, final4, limite, fecha, vence);

  -- Compras (cada parcela já na sua fatura; fatura_mes = mês do vencimento)
  insert into public.cartao_compras (user_id, cartao_id, descricao, valor, data_compra, fatura_mes, categoria_id, parcela, total_parcelas)
  select v_user, c.id, d.descricao, d.valor, d.data_compra::date, d.fatura_mes,
         (select k.id::text from public.categorias k where k.user_id = v_user and k.nome = d.categoria and k.tipo = 'DESPESA' limit 1),
         d.parcela, d.total_parcelas
  from (values
    ('Nubank Platinum', 'Supermercado Extra', 250.00, '2026-09-28', '2026-10', 'Alimentação', 1, 1),
    ('Nubank Platinum', 'Supermercado Extra', 312.40, '2026-10-03', '2026-10', 'Alimentação', 1, 1),
    ('Nubank Platinum', 'Posto Shell', 180.00, '2026-10-18', '2026-11', 'Transporte', 1, 1),
    ('Nubank Platinum', 'Netflix', 55.90, '2026-10-25', '2026-11', 'Assinaturas', 1, 1),
    ('Nubank Platinum', 'Restaurante Outback', 214.80, '2026-11-02', '2026-11', 'Alimentação', 1, 1),
    ('Nubank Platinum', 'Smartphone Samsung', 450.00, '2026-11-08', '2026-11', 'Lazer', 1, 6),
    ('Nubank Platinum', 'Smartphone Samsung', 450.00, '2026-11-08', '2026-12', 'Lazer', 2, 6),
    ('Nubank Platinum', 'Smartphone Samsung', 450.00, '2026-11-08', '2027-01', 'Lazer', 3, 6),
    ('Nubank Platinum', 'Smartphone Samsung', 450.00, '2026-11-08', '2027-02', 'Lazer', 4, 6),
    ('Nubank Platinum', 'Smartphone Samsung', 450.00, '2026-11-08', '2027-03', 'Lazer', 5, 6),
    ('Nubank Platinum', 'Smartphone Samsung', 450.00, '2026-11-08', '2027-04', 'Lazer', 6, 6),
    ('Nubank Platinum', 'Farmácia Pague Menos', 96.35, '2026-11-09', '2026-11', 'Saúde', 1, 1),
    ('Nubank Platinum', 'Spotify', 21.90, '2026-12-01', '2026-12', 'Assinaturas', 1, 1),
    ('Nubank Platinum', 'Livros Amazon', 134.90, '2026-12-05', '2026-12', 'Lazer', 1, 1),
    ('Nubank Platinum', 'Supermercado Extra', 421.55, '2026-12-10', '2026-12', 'Alimentação', 1, 1),
    ('Nubank Platinum', 'Uber', 38.40, '2026-12-14', '2027-01', 'Transporte', 1, 1),
    ('Nubank Platinum', 'Presentes de Natal (Magalu)', 299.90, '2026-12-20', '2027-01', 'Lazer', 1, 3),
    ('Nubank Platinum', 'Presentes de Natal (Magalu)', 299.90, '2026-12-20', '2027-02', 'Lazer', 2, 3),
    ('Nubank Platinum', 'Presentes de Natal (Magalu)', 299.90, '2026-12-20', '2027-03', 'Lazer', 3, 3),
    ('Inter Gold', 'Cadeira ergonômica', 300.00, '2026-10-30', '2026-11', 'Moradia', 1, 4),
    ('Inter Gold', 'Cadeira ergonômica', 300.00, '2026-10-30', '2026-12', 'Moradia', 2, 4),
    ('Inter Gold', 'Cadeira ergonômica', 300.00, '2026-10-30', '2027-01', 'Moradia', 3, 4),
    ('Inter Gold', 'Cadeira ergonômica', 300.00, '2026-10-30', '2027-02', 'Moradia', 4, 4),
    ('Inter Gold', 'iFood', 87.90, '2026-11-15', '2026-11', 'Alimentação', 1, 1),
    ('Inter Gold', 'Roupas Shein', 245.60, '2026-11-24', '2026-12', 'Lazer', 1, 1),
    ('Inter Gold', 'Posto Ipiranga', 210.00, '2026-12-02', '2026-12', 'Transporte', 1, 1),
    ('Inter Gold', 'Mercado Dia', 389.15, '2026-12-08', '2026-12', 'Alimentação', 1, 1),
    ('Inter Gold', 'Cinemark', 76.00, '2026-12-12', '2026-12', 'Lazer', 1, 1),
    ('Inter Gold', 'Drogasil', 134.20, '2026-12-18', '2026-12', 'Saúde', 1, 1),
    ('Inter Gold', 'Livraria Cultura', 59.90, '2026-12-21', '2027-01', 'Lazer', 1, 1),
    ('Itaú Click', 'Passagem aérea LATAM', 540.00, '2026-10-10', '2026-11', 'Lazer', 1, 3),
    ('Itaú Click', 'Passagem aérea LATAM', 540.00, '2026-10-10', '2026-12', 'Lazer', 2, 3),
    ('Itaú Click', 'Passagem aérea LATAM', 540.00, '2026-10-10', '2027-01', 'Lazer', 3, 3),
    ('Itaú Click', 'Hotel Booking', 980.00, '2026-11-05', '2026-12', 'Lazer', 1, 1),
    ('Itaú Click', 'Mercado Carrefour', 524.30, '2026-11-30', '2027-01', 'Alimentação', 1, 1),
    ('Itaú Click', 'Restaurante Fogo de Chão', 168.00, '2026-12-06', '2027-01', 'Alimentação', 1, 1),
    ('Itaú Click', 'Curso de inglês', 199.00, '2026-12-15', '2027-01', 'Saúde', 1, 6),
    ('Itaú Click', 'Curso de inglês', 199.00, '2026-12-15', '2027-02', 'Saúde', 2, 6),
    ('Itaú Click', 'Curso de inglês', 199.00, '2026-12-15', '2027-03', 'Saúde', 3, 6),
    ('Itaú Click', 'Curso de inglês', 199.00, '2026-12-15', '2027-04', 'Saúde', 4, 6),
    ('Itaú Click', 'Curso de inglês', 199.00, '2026-12-15', '2027-05', 'Saúde', 5, 6),
    ('Itaú Click', 'Curso de inglês', 199.00, '2026-12-15', '2027-06', 'Saúde', 6, 6),
    ('Itaú Click', 'Amazon Prime', 14.90, '2026-12-19', '2027-01', 'Assinaturas', 1, 1)
  ) as d(cartao, descricao, valor, data_compra, fatura_mes, categoria, parcela, total_parcelas)
  join public.cartoes_credito c on c.user_id = v_user and c.nome = d.cartao;

  -- Categoria usada nos pagamentos de fatura
  insert into public.categorias (user_id, nome, icone, tipo)
  select v_user, 'Cartão de crédito', 'credit_card', 'DESPESA'
  where not exists (select 1 from public.categorias where user_id = v_user and nome = 'Cartão de crédito' and tipo = 'DESPESA');

  -- Faturas pagas: despesa paga em transacoes_financeiras + registro da fatura paga
  for r in
    select * from (values
    ('Nubank Platinum', '2026-10', 562.40, '2026-10-19'),
    ('Nubank Platinum', '2026-11', 997.05, '2026-11-19'),
    ('Nubank Platinum', '2026-12', 1028.35, '2026-12-19'),
    ('Inter Gold', '2026-11', 387.90, '2026-11-27'),
    ('Itaú Click', '2026-11', 540.00, '2026-11-05'),
    ('Itaú Click', '2026-12', 1520.00, '2026-12-05')
    ) as p(cartao, mes, valor, vencimento)
  loop
    insert into public.transacoes_financeiras
      (user_id, descricao, valor, categoria_id, conta_id, data_vencimento, tipo, forma_pagamento, status, recorrente, parcelado)
    values (
      v_user, 'Fatura ' || r.cartao, r.valor,
      (select id from public.categorias where user_id = v_user and nome = 'Cartão de crédito' and tipo = 'DESPESA' limit 1),
      (select id from public.contas_bancarias where user_id = v_user and ativa order by padrao desc nulls last, created_at limit 1),
      r.vencimento::date, 'PAGAR', 'PIX', 'PAGO', false, false
    )
    returning id::text into v_tx;

    insert into public.cartao_faturas (user_id, cartao_id, mes, valor_pago, pago_em, transacao_id)
    select v_user, c.id, r.mes, r.valor, r.vencimento::date, v_tx
    from public.cartoes_credito c where c.user_id = v_user and c.nome = r.cartao;
  end loop;
end
$demo$;
