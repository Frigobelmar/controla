import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import Icon from './Icon';
import PizzaCategorias from './PizzaCategorias';
import { useAuth } from '../contexts/AuthContext';
import { getMonthlyFlow } from '../lib/database';

const currency = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// 1.250 -> "1,3k" | -800 -> "-800"
const compact = (v) => {
  const abs = Math.abs(v);
  const s = abs >= 1000 ? `${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1).replace('.', ',')}k` : String(Math.round(abs));
  return v < 0 ? `-${s}` : s;
};

const monthShort = (m) =>
  new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
const monthLong = (m) => {
  const s = new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// Eixo Y "redondo": passos de 1, 2, 2,5, 5 ou 10 × potência de 10
const niceTicks = (min, max) => {
  const span = Math.max(max - min, 1);
  const rough = span / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= rough) ?? 10 * pow;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
};

const W = 340, H = 210;
const PAD = { l: 38, r: 8, t: 12, b: 26 };

const Legend = ({ color, label, line }) => (
  <span className="flex items-center gap-1.5 text-xs text-on-surface-variant">
    {line
      ? <span className="w-3.5 h-0.5 rounded-full" style={{ background: color }} />
      : <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />}
    {label}
  </span>
);

const Stat = ({ label, value, tone }) => (
  <div className="rounded-2xl bg-surface-container px-3 py-2.5 min-w-0">
    <p className="text-[11px] text-on-surface-variant truncate">{label}</p>
    <p className={`font-headline font-bold text-sm mt-0.5 truncate ${tone ?? 'text-on-surface'}`}>{value}</p>
  </div>
);

/**
 * Gráfico de fluxo de caixa: barras de receitas × despesas por mês + linha do saldo acumulado.
 * Cada mês é tocável para ver os números. Desenhado em SVG (sem biblioteca de gráficos).
 */
const FluxoGrafico = ({ month, currentMonth, onClose }) => {
  const { user } = useAuth();
  const [count, setCount] = useState(6);        // 6 ou 12 meses
  const [mode, setMode] = useState('previsto'); // previsto = todos os lançamentos | realizado = só pagos
  const [result, setResult] = useState({ key: '', flow: [], error: false }); // resultado da última busca
  const [selected, setSelected] = useState(month);
  const [view, setView] = useState('fluxo');      // fluxo = barras/linha | pizza = por categoria

  // Janela: o mês aberto no Painel fica com meses anteriores e alguns à frente (previsão)
  const endMonth = useMemo(() => {
    const ahead = count === 6 ? 2 : 3;
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + ahead, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, [month, count]);

  const fetchKey = `${endMonth}|${count}`;

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getMonthlyFlow(user.id, endMonth, count)
      .then((flow) => { if (!cancelled) setResult({ key: fetchKey, flow, error: false }); })
      .catch((err) => {
        console.error('Erro ao carregar fluxo:', err);
        if (!cancelled) setResult({ key: fetchKey, flow: [], error: true });
      });
    return () => { cancelled = true; };
  }, [user, endMonth, count, fetchKey]);

  // carregando = a busca atual ainda não respondeu (evita setState síncrono dentro do efeito)
  const loading = result.key !== fetchKey;
  const error = !loading && result.error;
  const flow = result.flow;

  // Fechar com Esc
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Valores conforme o modo escolhido
  const data = useMemo(() => flow.map((f) => {
    const rec = mode === 'previsto' ? f.receitas : f.recebido;
    const des = mode === 'previsto' ? f.despesas : f.pago;
    return { month: f.month, rec, des, resultado: rec - des, anterior: f.anterior, saldo: f.anterior + rec - des };
  }), [flow, mode]);

  const chart = useMemo(() => {
    if (!data.length) return null;
    const maxBar = Math.max(...data.flatMap((d) => [d.rec, d.des]), 0);
    const lineVals = data.map((d) => d.saldo);
    const ticks = niceTicks(Math.min(0, ...lineVals), Math.max(maxBar, ...lineVals, 1));
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const plotW = W - PAD.l - PAD.r, plotH = H - PAD.t - PAD.b;
    const y = (v) => PAD.t + plotH - ((v - lo) / (hi - lo)) * plotH;
    const gw = plotW / data.length;
    const bw = Math.min(18, gw * 0.3);
    const cx = (i) => PAD.l + gw * i + gw / 2;
    const path = data.map((d, i) => `${i ? 'L' : 'M'}${cx(i).toFixed(1)},${y(d.saldo).toFixed(1)}`).join(' ');
    return { ticks, y, gw, bw, cx, path, zero: y(0), plotW };
  }, [data]);

  const sel = data.find((d) => d.month === selected) ?? data[data.length - 1];
  const totais = useMemo(() => ({
    rec: data.reduce((a, d) => a + d.rec, 0),
    des: data.reduce((a, d) => a + d.des, 0),
  }), [data]);
  const vazio = !loading && !error && data.every((d) => d.rec === 0 && d.des === 0);

  return (
    <motion.div
      className="fixed inset-0 z-[80] flex items-end md:items-center justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      role="dialog"
      aria-modal="true"
      aria-label="Gráfico do fluxo de movimentações"
    >
      <button aria-label="Fechar gráfico" onClick={onClose} className="absolute inset-0 bg-black/55 cursor-default" />

      <motion.div
        className="relative w-full max-w-xl max-h-[92dvh] overflow-y-auto bg-surface-container-low text-on-surface rounded-t-3xl md:rounded-3xl px-5 pt-5 shadow-2xl"
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
        initial={{ y: 60 }}
        animate={{ y: 0 }}
        exit={{ y: 60 }}
        transition={{ type: 'spring', damping: 30, stiffness: 320 }}
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-headline font-bold text-lg leading-tight">Fluxo de movimentações</h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {view === 'fluxo' ? 'Receitas, despesas e saldo mês a mês' : 'Para onde vai o dinheiro, por categoria'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center active:scale-90 transition shrink-0"
          >
            <Icon name="close" style={{ fontSize: 22 }} />
          </button>
        </div>

        {/* Visão: fluxo mensal | pizza por categoria */}
        <div className="segmented mb-3 whitespace-nowrap" role="group" aria-label="Tipo de gráfico">
          <button aria-pressed={view === 'fluxo'} onClick={() => setView('fluxo')}>
            <span className="inline-flex items-center justify-center gap-1.5"><Icon name="bar_chart" style={{ fontSize: 18 }} />Fluxo mensal</span>
          </button>
          <button aria-pressed={view === 'pizza'} onClick={() => setView('pizza')}>
            <span className="inline-flex items-center justify-center gap-1.5"><Icon name="pie_chart" style={{ fontSize: 18 }} />Por categoria</span>
          </button>
        </div>

        {/* Filtros */}
        <div className="flex gap-2 mb-4">
          <div className="segmented flex-1 whitespace-nowrap">
            <button aria-pressed={mode === 'previsto'} onClick={() => setMode('previsto')}>Previsto</button>
            <button aria-pressed={mode === 'realizado'} onClick={() => setMode('realizado')}>Realizado</button>
          </div>
          {view === 'fluxo' && (
            <div className="segmented shrink-0 whitespace-nowrap">
              <button aria-pressed={count === 6} onClick={() => setCount(6)}>6 meses</button>
              <button aria-pressed={count === 12} onClick={() => setCount(12)}>12 meses</button>
            </div>
          )}
        </div>

        {view === 'pizza' ? (
          <PizzaCategorias month={month} mode={mode} />
        ) : loading ? (
          <div className="h-[210px] flex items-center justify-center">
            <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="h-[210px] flex flex-col items-center justify-center text-center text-sm text-on-surface-variant gap-2">
            <Icon name="error" style={{ fontSize: 32 }} />
            Não foi possível carregar o gráfico.
          </div>
        ) : vazio ? (
          <div className="h-[210px] flex flex-col items-center justify-center text-center text-sm text-on-surface-variant gap-2">
            <Icon name="bar_chart" style={{ fontSize: 36 }} />
            Sem movimentações neste período.
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-auto select-none"
              role="img"
              aria-label={`Receitas e despesas de ${monthLong(data[0].month)} a ${monthLong(data[data.length - 1].month)}`}
            >
              {/* grade + eixo Y */}
              {chart.ticks.map((t) => (
                <g key={t}>
                  <line x1={PAD.l} x2={W - PAD.r} y1={chart.y(t)} y2={chart.y(t)}
                    stroke="var(--outline-variant)" strokeWidth={t === 0 ? 1 : 0.5} strokeOpacity={t === 0 ? 0.9 : 0.5}
                    strokeDasharray={t === 0 ? undefined : '3 3'} />
                  <text x={PAD.l - 6} y={chart.y(t) + 3} textAnchor="end" fontSize="9" fill="var(--on-surface-variant)">{compact(t)}</text>
                </g>
              ))}

              {data.map((d, i) => {
                const futuro = d.month > currentMonth;
                const isSel = d.month === sel?.month;
                const baseY = chart.zero;
                const hRec = Math.max(baseY - chart.y(d.rec), d.rec > 0 ? 2 : 0);
                const hDes = Math.max(baseY - chart.y(d.des), d.des > 0 ? 2 : 0);
                return (
                  <g key={d.month} opacity={futuro ? 0.6 : 1}>
                    {isSel && (
                      <rect x={PAD.l + chart.gw * i + 1} y={PAD.t} width={chart.gw - 2} height={H - PAD.t - PAD.b}
                        rx="8" fill="var(--primary-fixed)" fillOpacity="0.1" />
                    )}
                    <motion.rect x={chart.cx(i) - chart.bw - 1} width={chart.bw} rx="3" fill="var(--success)"
                      initial={{ height: 0, y: baseY }} animate={{ height: hRec, y: baseY - hRec }}
                      transition={{ duration: 0.45, delay: i * 0.03 }} />
                    <motion.rect x={chart.cx(i) + 1} width={chart.bw} rx="3" fill="var(--error)"
                      initial={{ height: 0, y: baseY }} animate={{ height: hDes, y: baseY - hDes }}
                      transition={{ duration: 0.45, delay: i * 0.03 }} />
                    <text x={chart.cx(i)} y={H - 8} textAnchor="middle" fontSize="10"
                      fontWeight={isSel ? 700 : 500} fill={isSel ? 'var(--primary-fixed)' : 'var(--on-surface-variant)'}>
                      {monthShort(d.month)}
                    </text>
                  </g>
                );
              })}

              {/* saldo acumulado */}
              <path d={chart.path} fill="none" stroke="var(--primary-fixed)" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
              {data.map((d, i) => (
                <circle key={d.month} cx={chart.cx(i)} cy={chart.y(d.saldo)} r={d.month === sel?.month ? 4.5 : 3}
                  fill="var(--surface-low)" stroke="var(--primary-fixed)" strokeWidth="2" />
              ))}

              {/* áreas de toque (um mês por coluna) */}
              {data.map((d, i) => (
                <rect key={d.month} x={PAD.l + chart.gw * i} y={0} width={chart.gw} height={H}
                  fill="transparent" className="cursor-pointer outline-none" role="button" tabIndex={0}
                  aria-label={`${monthLong(d.month)}: receitas ${currency(d.rec)}, despesas ${currency(d.des)}`}
                  onClick={() => setSelected(d.month)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(d.month); } }} />
              ))}
            </svg>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 mb-4 px-1">
              <Legend color="var(--success)" label="Receitas" />
              <Legend color="var(--error)" label="Despesas" />
              <Legend color="var(--primary-fixed)" label="Saldo acumulado" line />
              {data.some((d) => d.month > currentMonth) && (
                <span className="text-[11px] text-on-surface-variant/80 ml-auto">Meses futuros = previsão</span>
              )}
            </div>

            {/* Detalhe do mês tocado */}
            {sel && (
              <div className="mb-3">
                <p className="text-sm font-semibold mb-2 px-1">{monthLong(sel.month)}</p>
                <div className="grid grid-cols-2 gap-2">
                  <Stat label="Receitas" value={currency(sel.rec)} tone="text-success" />
                  <Stat label="Despesas" value={currency(sel.des)} tone="text-error" />
                  <Stat label="Resultado do mês" value={currency(sel.resultado)} tone={sel.resultado >= 0 ? 'text-success' : 'text-error'} />
                  <Stat label="Saldo acumulado" value={currency(sel.saldo)} tone="text-primary-fixed" />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between rounded-2xl border border-outline-variant/30 px-4 py-3 text-xs text-on-surface-variant">
              <span>No período ({data.length} meses)</span>
              <span>
                <span className="text-success font-semibold">{currency(totais.rec)}</span>
                {' entradas · '}
                <span className="text-error font-semibold">{currency(totais.des)}</span>
                {' saídas'}
              </span>
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  );
};

export default FluxoGrafico;
