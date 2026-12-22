/* ────────────────────────────────────────────────────────────────────────────
   Regras de fatura (funções puras; datas sempre 'YYYY-MM-DD', sem fuso)
   - A fatura é identificada pelo MÊS DO VENCIMENTO ('YYYY-MM').
   - Se o vencimento é depois do fechamento (ex.: fecha 12, vence 19) a fatura fecha no mesmo mês;
     se é antes ou igual (ex.: fecha 28, vence 5) ela fechou no mês anterior.
   - Compra feita no dia do fechamento já entra na próxima fatura.
   ──────────────────────────────────────────────────────────────────────────── */
const pad = (n) => String(n).padStart(2, '0');

export const hojeISO = () => new Date().toLocaleDateString('sv-SE');

export const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export function datasDaFatura(cartao, mes) {
  const fechaNoMesAnterior = cartao.dia_vencimento <= cartao.dia_fechamento;
  const mesFechamento = fechaNoMesAnterior ? addMonths(mes, -1) : mes;
  return {
    fechamento: `${mesFechamento}-${pad(cartao.dia_fechamento)}`,
    vencimento: `${mes}-${pad(cartao.dia_vencimento)}`,
  };
}

/** Em qual fatura (mês do vencimento) uma compra feita em `dataCompra` vai cair. */
export function faturaDaCompra(cartao, dataCompra) {
  const base = dataCompra.slice(0, 7);
  for (let n = 0; n <= 2; n++) {
    const mes = addMonths(base, n);
    if (datasDaFatura(cartao, mes).fechamento > dataCompra) return mes;
  }
  return addMonths(base, 2);
}

/** PAGA | VENCIDA | FECHADA (aguardando pagamento) | ABERTA (recebendo compras) | FUTURA */
export function statusFatura(cartao, mes, paga, hoje = hojeISO()) {
  if (paga) return 'PAGA';
  const { fechamento, vencimento } = datasDaFatura(cartao, mes);
  if (hoje > vencimento) return 'VENCIDA';
  if (hoje >= fechamento) return 'FECHADA';
  return mes === faturaDaCompra(cartao, hoje) ? 'ABERTA' : 'FUTURA';
}

// soma em centavos para não acumular erro de ponto flutuante (1354.9499999999998)
export const soma = (lista) => Math.round(lista.reduce((acc, c) => acc + Number(c.valor) * 100, 0)) / 100;
