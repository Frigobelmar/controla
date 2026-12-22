import { supabase } from './supabase';
import { notificarLancamentosWhatsapp } from './whatsapp';
import { getCategories, createCategory, deleteTransaction } from './database';
import { addMonths, faturaDaCompra, hojeISO } from './faturaRegras';

// regras puras de fatura (datas de fechamento/vencimento, status) ficam em faturaRegras.js
export * from './faturaRegras';

/* ────────────────────────────────────────────────────────────────────────────
   Acesso ao banco (tabelas criadas por cartoes_schema.sql)
   ──────────────────────────────────────────────────────────────────────────── */
/** true quando a migração cartoes_schema.sql ainda não foi aplicada no Supabase */
export const tabelaAusente = (err) =>
  !!err && (err.code === 'PGRST205' || err.code === '42P01' || /does not exist|schema cache/i.test(err.message || ''));

export async function getCartoes(userId) {
  const { data, error } = await supabase
    .from('cartoes_credito').select('*').eq('user_id', userId).eq('ativo', true).order('created_at');
  if (error) throw error;
  return data ?? [];
}

export async function createCartao(userId, c) {
  const { data, error } = await supabase
    .from('cartoes_credito')
    .insert([{
      user_id: userId,
      nome: c.nome,
      bandeira: c.bandeira,
      banco_nome: c.banco_nome || null,
      cor_inicio: c.cor_inicio,
      cor_fim: c.cor_fim,
      final_cartao: c.final_cartao || null,
      titular: c.titular || null,
      limite: c.limite,
      dia_fechamento: c.dia_fechamento,
      dia_vencimento: c.dia_vencimento,
    }])
    .select();
  if (error) throw error;
  return data[0];
}

export async function deleteCartao(id) {
  // as compras e faturas do cartão saem junto (ON DELETE CASCADE)
  const { error } = await supabase.from('cartoes_credito').delete().eq('id', id);
  if (error) throw error;
}

export async function getCompras(userId) {
  const { data, error } = await supabase
    .from('cartao_compras').select('*').eq('user_id', userId)
    .order('data_compra', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Cria a compra; se parcelada, uma linha por parcela, cada uma na sua fatura. */
export async function createCompra(userId, cartao, { descricao, valor, data, categoriaId, parcelas = 1 }) {
  const primeira = faturaDaCompra(cartao, data);
  const total = Math.max(1, parcelas);
  // divide em centavos para as parcelas fecharem exatamente o valor total
  const centavos = Math.round(valor * 100);
  const base = Math.floor(centavos / total);
  const sobra = centavos - base * total;

  const linhas = Array.from({ length: total }, (_, i) => ({
    user_id: userId,
    cartao_id: cartao.id,
    descricao,
    valor: (base + (i === 0 ? sobra : 0)) / 100,
    data_compra: data,
    fatura_mes: addMonths(primeira, i),
    categoria_id: categoriaId ? String(categoriaId) : null,
    parcela: i + 1,
    total_parcelas: total,
  }));
  const { data: criadas, error } = await supabase.from('cartao_compras').insert(linhas).select('id');
  if (error) throw error;
  notificarLancamentosWhatsapp((criadas ?? []).map((c) => c.id), 'cartao_compras'); // avisa no WhatsApp e pergunta a categoria
  return linhas.length;
}

export async function deleteCompra(id) {
  const { error } = await supabase.from('cartao_compras').delete().eq('id', id);
  if (error) throw error;
}

export async function getFaturasPagas(userId) {
  const { data, error } = await supabase.from('cartao_faturas').select('*').eq('user_id', userId);
  if (error) throw error;
  return data ?? [];
}

/**
 * Paga a fatura: gera uma despesa PAGA em transacoes_financeiras (a saída de dinheiro real,
 * que passa a valer no saldo, no Painel e nos gráficos) e marca a fatura como paga.
 * As compras do cartão em si não entram no saldo — só o pagamento da fatura.
 */
export async function pagarFatura(userId, cartao, mes, valor, contaId) {
  let categorias = await getCategories(userId);
  let categoria = categorias.find((c) => c.nome === 'Cartão de crédito');
  if (!categoria) {
    categoria = await createCategory(userId, { nome: 'Cartão de crédito', icone: 'credit_card', tipo: 'despesa' });
  }

  const hoje = hojeISO();
  const { data: tx, error: txError } = await supabase
    .from('transacoes_financeiras')
    .insert([{
      user_id: userId,
      descricao: `Fatura ${cartao.nome}`,
      valor,
      categoria_id: categoria.id,
      conta_id: contaId || null,
      data_vencimento: hoje,
      tipo: 'PAGAR',
      forma_pagamento: 'PIX',
      status: 'PAGO',
      recorrente: false,
      parcelado: false,
    }])
    .select();
  if (txError) throw txError;

  const { error } = await supabase.from('cartao_faturas').insert([{
    user_id: userId, cartao_id: cartao.id, mes, valor_pago: valor, pago_em: hoje, transacao_id: String(tx[0].id),
  }]);
  if (error) {
    await deleteTransaction(tx[0].id).catch(() => {}); // não deixa a despesa órfã
    throw error;
  }
}

export async function desfazerPagamento(fatura) {
  if (fatura.transacao_id) await deleteTransaction(fatura.transacao_id);
  const { error } = await supabase.from('cartao_faturas').delete().eq('id', fatura.id);
  if (error) throw error;
}
