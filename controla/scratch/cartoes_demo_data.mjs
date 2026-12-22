// Dados de exemplo de cartões de crédito (conta demo). Usa as mesmas regras de fatura do app.
import { faturaDaCompra, addMonths, datasDaFatura } from '../src/lib/faturaRegras.js';

export const CARTOES_DEMO = [
  { nome: 'Nubank Platinum', banco_nome: 'Nubank', bandeira: 'MASTERCARD', cor_inicio: '#8a05be', cor_fim: '#4a0272', final_cartao: '4821', limite: 8000, dia_fechamento: 12, dia_vencimento: 19 },
  { nome: 'Inter Gold',      banco_nome: 'Inter',  bandeira: 'MASTERCARD', cor_inicio: '#ff7a00', cor_fim: '#c24e00', final_cartao: '1190', limite: 4500, dia_fechamento: 20, dia_vencimento: 27 },
  { nome: 'Itaú Click',      banco_nome: 'Itaú',   bandeira: 'VISA',       cor_inicio: '#ec7000', cor_fim: '#14233f', final_cartao: '7733', limite: 12000, dia_fechamento: 28, dia_vencimento: 5 },
];

// [cartão, data da compra, descrição, valor total, categoria, parcelas]
export const COMPRAS_DEMO = [
  // Nubank (fecha 12 / vence 19)
  ['Nubank Platinum', '2026-09-28', 'Supermercado Extra', 250.00, 'Alimentação', 1],
  ['Nubank Platinum', '2026-10-03', 'Supermercado Extra', 312.40, 'Alimentação', 1],
  ['Nubank Platinum', '2026-10-18', 'Posto Shell', 180.00, 'Transporte', 1],
  ['Nubank Platinum', '2026-10-25', 'Netflix', 55.90, 'Assinaturas', 1],
  ['Nubank Platinum', '2026-11-02', 'Restaurante Outback', 214.80, 'Alimentação', 1],
  ['Nubank Platinum', '2026-11-08', 'Smartphone Samsung', 2700.00, 'Lazer', 6],
  ['Nubank Platinum', '2026-11-09', 'Farmácia Pague Menos', 96.35, 'Saúde', 1],
  ['Nubank Platinum', '2026-12-01', 'Spotify', 21.90, 'Assinaturas', 1],
  ['Nubank Platinum', '2026-12-05', 'Livros Amazon', 134.90, 'Lazer', 1],
  ['Nubank Platinum', '2026-12-10', 'Supermercado Extra', 421.55, 'Alimentação', 1],
  ['Nubank Platinum', '2026-12-14', 'Uber', 38.40, 'Transporte', 1],
  ['Nubank Platinum', '2026-12-20', 'Presentes de Natal (Magalu)', 899.70, 'Lazer', 3],
  // Inter (fecha 20 / vence 27)
  ['Inter Gold', '2026-10-30', 'Cadeira ergonômica', 1200.00, 'Moradia', 4],
  ['Inter Gold', '2026-11-15', 'iFood', 87.90, 'Alimentação', 1],
  ['Inter Gold', '2026-11-24', 'Roupas Shein', 245.60, 'Lazer', 1],
  ['Inter Gold', '2026-12-02', 'Posto Ipiranga', 210.00, 'Transporte', 1],
  ['Inter Gold', '2026-12-08', 'Mercado Dia', 389.15, 'Alimentação', 1],
  ['Inter Gold', '2026-12-12', 'Cinemark', 76.00, 'Lazer', 1],
  ['Inter Gold', '2026-12-18', 'Drogasil', 134.20, 'Saúde', 1],
  ['Inter Gold', '2026-12-21', 'Livraria Cultura', 59.90, 'Lazer', 1],
  // Itaú (fecha 28 / vence 5)
  ['Itaú Click', '2026-10-10', 'Passagem aérea LATAM', 1620.00, 'Lazer', 3],
  ['Itaú Click', '2026-11-05', 'Hotel Booking', 980.00, 'Lazer', 1],
  ['Itaú Click', '2026-11-30', 'Mercado Carrefour', 524.30, 'Alimentação', 1],
  ['Itaú Click', '2026-12-06', 'Restaurante Fogo de Chão', 168.00, 'Alimentação', 1],
  ['Itaú Click', '2026-12-15', 'Curso de inglês', 1194.00, 'Saúde', 6],
  ['Itaú Click', '2026-12-19', 'Amazon Prime', 14.90, 'Assinaturas', 1],
];

// Faturas já pagas: [cartão, mês da fatura (vencimento)]
export const PAGAS_DEMO = [
  ['Nubank Platinum', '2026-10'], ['Nubank Platinum', '2026-11'], ['Nubank Platinum', '2026-12'],
  ['Inter Gold', '2026-11'],
  ['Itaú Click', '2026-11'], ['Itaú Click', '2026-12'],
];

/** Expande parcelas, associa cada linha à fatura certa (mesma regra do app) e calcula totais por fatura. */
export function expandirCompras(cartoes = CARTOES_DEMO, compras = COMPRAS_DEMO) {
  const linhas = [];
  for (const [nomeCartao, data, descricao, valor, categoria, parcelas] of compras) {
    const cartao = cartoes.find((c) => c.nome === nomeCartao);
    const primeira = faturaDaCompra(cartao, data);
    const cents = Math.round(valor * 100), base = Math.floor(cents / parcelas), sobra = cents - base * parcelas;
    for (let i = 0; i < parcelas; i++) {
      linhas.push({ cartao: nomeCartao, descricao, valor: (base + (i === 0 ? sobra : 0)) / 100, data_compra: data, fatura_mes: addMonths(primeira, i), categoria, parcela: i + 1, total_parcelas: parcelas });
    }
  }
  return linhas;
}

export function totaisPorFatura(linhas) {
  const t = {};
  for (const l of linhas) t[`${l.cartao}|${l.fatura_mes}`] = Math.round(((t[`${l.cartao}|${l.fatura_mes}`] ?? 0) + l.valor) * 100) / 100;
  return t;
}
export { datasDaFatura };
