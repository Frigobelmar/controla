import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import Icon from './Icon';
import { useAuth } from '../contexts/AuthContext';
import { getCategoryBreakdown } from '../lib/database';

const currency = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// receitas em tons frios/verdes (nada de vermelho, que lembra despesa); despesas com cores bem distintas
const PALETTE_DESPESAS = ['#5b5ff5', '#ff5a5f', '#30b9d8', '#f5a623', '#a371f7', '#2fc27a', '#f472b6'];
const PALETTE_RECEITAS = ['#30d158', '#30b9d8', '#5b5ff5', '#a371f7', '#f5a623', '#2fc27a', '#f472b6'];
const OUTROS_COLOR = '#8b8b9c';
const MAX_FATIAS = 6; // as demais categorias viram "Outros"

const monthAbbr = (m) => {
  const s = new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '').replace(' de ', '/');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const R = 72, STROKE = 28, C = 2 * Math.PI * R;

/**
 * Pizza (rosca) das receitas ou despesas por categoria, num período que termina no mês aberto no Painel.
 */
const PizzaCategorias = ({ month, mode }) => {
  const { user } = useAuth();
  const [tipo, setTipo] = useState('PAGAR');   // PAGAR = despesas | RECEBER = receitas
  const [meses, setMeses] = useState(1);       // período: 1, 3, 6 ou 12 meses
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState({ key: '', rows: [], error: false });

  const fetchKey = `${month}|${meses}`;
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getCategoryBreakdown(user.id, month, meses)
      .then((rows) => { if (!cancelled) setResult({ key: fetchKey, rows, error: false }); })
      .catch((err) => {
        console.error('Erro ao carregar categorias:', err);
        if (!cancelled) setResult({ key: fetchKey, rows: [], error: true });
      });
    return () => { cancelled = true; };
  }, [user, month, meses, fetchKey]);

  const loading = result.key !== fetchKey;
  const error = !loading && result.error;

  const { fatias, total } = useMemo(() => {
    const porCategoria = new Map();
    for (const t of result.rows) {
      if (t.tipo !== tipo) continue;
      if (mode === 'realizado' && t.status !== 'PAGO') continue;
      const nome = t.categorias?.nome || 'Sem categoria';
      const atual = porCategoria.get(nome) ?? { nome, icone: t.categorias?.icone || 'category', valor: 0 };
      atual.valor += parseFloat(t.valor);
      porCategoria.set(nome, atual);
    }
    const ordenadas = [...porCategoria.values()].sort((a, b) => b.valor - a.valor);
    const paleta = tipo === 'PAGAR' ? PALETTE_DESPESAS : PALETTE_RECEITAS;
    const topo = ordenadas.slice(0, MAX_FATIAS).map((c, i) => ({ ...c, color: paleta[i % paleta.length] }));
    const resto = ordenadas.slice(MAX_FATIAS);
    if (resto.length) {
      topo.push({ nome: 'Outros', icone: 'more_horiz', valor: resto.reduce((a, c) => a + c.valor, 0), color: OUTROS_COLOR });
    }
    const soma = topo.reduce((a, c) => a + c.valor, 0);
    const comArco = [];
    for (const c of topo) {
      const frac = soma ? c.valor / soma : 0;
      const ultimo = comArco[comArco.length - 1];
      comArco.push({ ...c, frac, inicio: ultimo ? ultimo.inicio + ultimo.frac : 0 });
    }
    return { fatias: comArco, total: soma };
  }, [result.rows, tipo, mode]);

  const ativa = fatias.find((f) => f.nome === selected) ?? null;
  const periodoLabel = meses === 1
    ? monthAbbr(month)
    : (() => {
        const [y, m] = month.split('-').map(Number);
        const d = new Date(y, m - 1 - (meses - 1), 1);
        return `${monthAbbr(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)} – ${monthAbbr(month)}`;
      })();
  const corTipo = tipo === 'PAGAR' ? 'text-error' : 'text-success';

  return (
    <div>
      <div className="segmented mb-3 whitespace-nowrap" role="group" aria-label="Tipo">
        <button aria-pressed={tipo === 'PAGAR'} onClick={() => { setTipo('PAGAR'); setSelected(null); }}>Despesas</button>
        <button aria-pressed={tipo === 'RECEBER'} onClick={() => { setTipo('RECEBER'); setSelected(null); }}>Receitas</button>
      </div>
      <div className="segmented mb-4 whitespace-nowrap" role="group" aria-label="Período">
        {[[1, 'Mês'], [3, '3 meses'], [6, '6 meses'], [12, '12 meses']].map(([n, label]) => (
          <button key={n} aria-pressed={meses === n} onClick={() => { setMeses(n); setSelected(null); }}>{label}</button>
        ))}
      </div>

      <p className="text-xs text-on-surface-variant text-center mb-2">{periodoLabel}</p>

      {loading ? (
        <div className="h-[220px] flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="h-[220px] flex flex-col items-center justify-center text-center text-sm text-on-surface-variant gap-2">
          <Icon name="error" style={{ fontSize: 32 }} />
          Não foi possível carregar o gráfico.
        </div>
      ) : total === 0 ? (
        <div className="h-[220px] flex flex-col items-center justify-center text-center text-sm text-on-surface-variant gap-2">
          <Icon name="pie_chart" style={{ fontSize: 36 }} />
          {tipo === 'PAGAR' ? 'Sem despesas' : 'Sem receitas'}{mode === 'realizado' ? ' pagas' : ''} neste período.
        </div>
      ) : (
        <>
          <div className="relative mx-auto w-full max-w-[250px]">
            <svg viewBox="0 0 200 200" className="w-full h-auto" role="img"
              aria-label={`${tipo === 'PAGAR' ? 'Despesas' : 'Receitas'} por categoria, ${periodoLabel}`}>
              <circle cx="100" cy="100" r={R} fill="none" stroke="var(--surface-container)" strokeWidth={STROKE} />
              <g transform="rotate(-90 100 100)">
                {fatias.map((f, i) => {
                  const gap = fatias.length > 1 ? 1.5 : 0;
                  const len = Math.max(f.frac * C - gap, 0.5);
                  const dim = ativa && ativa.nome !== f.nome;
                  return (
                    <motion.circle
                      key={`${tipo}-${meses}-${f.nome}`}
                      cx="100" cy="100" r={R} fill="none"
                      stroke={f.color}
                      strokeWidth={ativa?.nome === f.nome ? STROKE + 6 : STROKE}
                      strokeDashoffset={-f.inicio * C}
                      initial={{ strokeDasharray: `0 ${C}` }}
                      animate={{ strokeDasharray: `${len} ${C - len}`, opacity: dim ? 0.35 : 1 }}
                      transition={{ duration: 0.6, delay: i * 0.05 }}
                      className="cursor-pointer"
                      onClick={() => setSelected(selected === f.nome ? null : f.nome)}
                    />
                  );
                })}
              </g>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-12">
              <span className="text-[11px] text-on-surface-variant leading-tight truncate max-w-full">
                {ativa ? ativa.nome : tipo === 'PAGAR' ? 'Total de despesas' : 'Total de receitas'}
              </span>
              <span className={`font-headline font-bold text-base leading-tight mt-0.5 ${ativa ? 'text-on-surface' : corTipo}`}>
                {currency(ativa ? ativa.valor : total)}
              </span>
              {ativa && (
                <span className="text-[11px] text-on-surface-variant mt-0.5">{(ativa.frac * 100).toFixed(1).replace('.', ',')}%</span>
              )}
            </div>
          </div>

          {/* Legenda detalhada */}
          <ul className="mt-4 divide-y divide-outline-variant/20 rounded-2xl bg-surface-container overflow-hidden">
            {fatias.map((f) => (
              <li key={f.nome}>
                <button
                  onClick={() => setSelected(selected === f.nome ? null : f.nome)}
                  aria-pressed={ativa?.nome === f.nome}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 text-left transition-colors ${ativa?.nome === f.nome ? 'bg-primary-fixed/10' : ''}`}
                >
                  <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `${f.color}26`, color: f.color }}>
                    <Icon name={f.icone} style={{ fontSize: 18 }} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold truncate">{f.nome}</span>
                    <span className="block h-1.5 rounded-full bg-outline-variant/30 mt-1.5 overflow-hidden">
                      <span className="block h-full rounded-full" style={{ width: `${f.frac * 100}%`, background: f.color }} />
                    </span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-sm font-bold font-headline">{currency(f.valor)}</span>
                    <span className="block text-[11px] text-on-surface-variant">{(f.frac * 100).toFixed(1).replace('.', ',')}%</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};

export default PizzaCategorias;
