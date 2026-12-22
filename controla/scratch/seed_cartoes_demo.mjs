// Carrega cartões, compras e faturas de exemplo na conta demo.
// Pré-requisito: rodar cartoes_schema.sql no Supabase. Uso (na pasta controla/controla):
//   DEMO_EMAIL=demo@controlamais.net DEMO_PASSWORD=... node --env-file=.env scratch/seed_cartoes_demo.mjs
import { createClient } from '@supabase/supabase-js';
import { CARTOES_DEMO, expandirCompras, totaisPorFatura, PAGAS_DEMO } from './cartoes_demo_data.mjs';
import { datasDaFatura } from '../src/lib/faturaRegras.js';

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);
const { data: auth, error: authError } = await sb.auth.signInWithPassword({ email: process.env.DEMO_EMAIL, password: process.env.DEMO_PASSWORD });
if (authError) { console.error('login:', authError.message); process.exit(1); }
const uid = auth.user.id;
const falha = (rotulo, r) => { if (r.error) { console.error(rotulo + ':', r.error.message); process.exit(1); } return r.data; };

const existentes = await sb.from('cartoes_credito').select('id').eq('user_id', uid).limit(1);
if (existentes.error) {
  console.error(/schema cache|does not exist/i.test(existentes.error.message)
    ? 'As tabelas de cartões ainda não existem. Rode cartoes_schema.sql no SQL Editor do Supabase primeiro.'
    : 'cartoes_credito: ' + existentes.error.message);
  process.exit(1);
}
if (existentes.data.length) { console.log('A conta já tem cartões; nada a fazer.'); process.exit(0); }

const cartoes = falha('cartões', await sb.from('cartoes_credito').insert(CARTOES_DEMO.map((c) => ({ user_id: uid, titular: 'DEMO', ...c }))).select());
const idCartao = Object.fromEntries(cartoes.map((c) => [c.nome, c.id]));

const cats = falha('categorias', await sb.from('categorias').select('id,nome,tipo').eq('user_id', uid));
const idCat = (nome) => cats.find((c) => c.nome === nome && c.tipo === 'DESPESA')?.id ?? null;
const linhas = expandirCompras();
falha('compras', await sb.from('cartao_compras').insert(linhas.map((l) => ({
  user_id: uid, cartao_id: idCartao[l.cartao], descricao: l.descricao, valor: l.valor, data_compra: l.data_compra,
  fatura_mes: l.fatura_mes, categoria_id: idCat(l.categoria) ? String(idCat(l.categoria)) : null, parcela: l.parcela, total_parcelas: l.total_parcelas,
}))));
console.log('cartões:', cartoes.length, '| compras (parcelas):', linhas.length);

// Faturas pagas: gera a despesa paga correspondente (como o botão "Pagar fatura" do app)
let catCartao = idCat('Cartão de crédito');
if (!catCartao) catCartao = falha('categoria', await sb.from('categorias').insert([{ user_id: uid, nome: 'Cartão de crédito', icone: 'credit_card', tipo: 'DESPESA' }]).select())[0].id;
const contas = falha('contas', await sb.from('contas_bancarias').select('id,padrao').eq('user_id', uid).eq('ativa', true));
const conta = contas.find((c) => c.padrao)?.id ?? contas[0]?.id ?? null;
const totais = totaisPorFatura(linhas);
for (const [nome, mes] of PAGAS_DEMO) {
  const cartao = cartoes.find((c) => c.nome === nome);
  const valor = totais[`${nome}|${mes}`] ?? 0;
  const venc = datasDaFatura(cartao, mes).vencimento;
  const tx = falha('pagamento', await sb.from('transacoes_financeiras').insert([{
    user_id: uid, descricao: `Fatura ${nome}`, valor, categoria_id: catCartao, conta_id: conta, data_vencimento: venc,
    tipo: 'PAGAR', forma_pagamento: 'PIX', status: 'PAGO', recorrente: false, parcelado: false,
  }]).select());
  falha('fatura paga', await sb.from('cartao_faturas').insert([{ user_id: uid, cartao_id: cartao.id, mes, valor_pago: valor, pago_em: venc, transacao_id: String(tx[0].id) }]));
}
console.log('faturas pagas:', PAGAS_DEMO.length);
await sb.auth.signOut();
