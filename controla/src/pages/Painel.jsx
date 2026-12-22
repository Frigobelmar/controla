import { useState, useEffect, useCallback, useRef } from 'react';
import { AnimatePresence } from 'framer-motion';
import Icon from '../components/Icon';
import FluxoGrafico from '../components/FluxoGrafico';
import { useAuth } from '../contexts/AuthContext';
import { getSummaryStats, getTransactions, getEventsByDateRange, getMonthRange } from '../lib/database';
import { useTransactionsRealtime } from '../hooks/useTransactionsRealtime';
import { formatDate } from '../lib/utils';

const today = new Date().toLocaleDateString('sv-SE');
const currentMonth = today.slice(0, 7); // 'YYYY-MM'

// Avança/volta meses ('YYYY-MM'), virando o ano automaticamente
const shiftMonth = (month, delta) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const monthLabel = (month, opts = { month: 'long', year: 'numeric' }) =>
  new Date(`${month}-15T12:00:00`).toLocaleDateString('pt-BR', opts);

const formatCurrency = (val) =>
  Number(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const getEventStyles = (tipo) => {
  const mapping = {
    'REUNIAO_CLIENTE': { dot: 'bg-primary-fixed', text: 'text-primary-fixed' },
    'PRAZO_ENTREGA':   { dot: 'bg-error',         text: 'text-error' },
    'PESSOAL':         { dot: 'bg-on-surface-variant', text: 'text-on-surface-variant' },
    'PROFISSIONAL':    { dot: 'bg-primary-fixed/60',   text: 'text-on-surface-variant' },
  };
  return mapping[tipo] || mapping['PROFISSIONAL'];
};

// Cabeçalho de seção: título em negrito + seta, como "Últimas transações ›" no modelo
const SectionTitle = ({ children, onClick, action }) => (
  <div className="flex justify-between items-center mb-3 px-1">
    <h3 className="font-headline font-bold text-lg text-on-surface">{children}</h3>
    {onClick && (
      <button
        onClick={onClick}
        className="flex items-center gap-0.5 text-sm font-medium text-primary-fixed active:opacity-60"
      >
        {action}
        <Icon name="chevron_right" style={{ fontSize: 20 }} />
      </button>
    )}
  </div>
);

const Spinner = () => (
  <div className="py-14 flex justify-center">
    <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
  </div>
);

const EmptyState = ({ icon, text, actionLabel, onAction }) => (
  <div className="py-12 text-center app-card border border-dashed border-outline-variant/40">
    <Icon name={icon} className="text-on-surface-variant/50 mb-2" style={{ fontSize: 36 }} />
    <p className="text-on-surface-variant text-sm">{text}</p>
    <button onClick={onAction} className="mt-3 text-primary-fixed text-sm font-semibold active:opacity-60">
      {actionLabel}
    </button>
  </div>
);

// Tile de acesso rápido: ícone em círculo tingido + rótulo curto
const QuickAction = ({ icon, label, onClick, tint = 'primary', filled = false }) => {
  const tints = {
    primary: 'bg-primary-fixed/15 text-primary-fixed',
    success: 'bg-success/15 text-success',
    error:   'bg-error/15 text-error',
  };
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center gap-2.5 py-4 px-2 rounded-2xl active:scale-95 transition-transform duration-200 ${
        filled ? 'bg-primary-fixed text-on-primary' : 'app-card'
      }`}
    >
      <span className={`w-11 h-11 rounded-full flex items-center justify-center ${filled ? 'bg-white/20 text-on-primary' : tints[tint]}`}>
        <Icon name={icon} style={{ fontSize: 22 }} />
      </span>
      <span className={`text-[13px] font-medium leading-tight text-center ${filled ? 'text-on-primary' : 'text-on-surface'}`}>
        {label}
      </span>
    </button>
  );
};

const Painel = ({ setTab, openTransaction, openAI, openTask }) => {
  const { user } = useAuth();
  const [stats, setStats]             = useState({ saldo: 0, receitas: 0, despesas: 0 });
  const [transactions, setTransactions] = useState([]);
  const [events, setEvents]           = useState([]);
  const [loading, setLoading]         = useState(true);
  const [month, setMonth]             = useState(currentMonth);
  const [showChart, setShowChart]     = useState(false);
  const requestId = useRef(0); // descarta respostas de meses já trocados (cliques rápidos nas setas)

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!user) return;
    const myRequest = ++requestId.current;
    if (!silent) setLoading(true);
    try {
      const { start, end } = getMonthRange(month);
      const [statsData, txData, evData] = await Promise.all([
        getSummaryStats(user.id, month),
        getTransactions(user.id, { startDate: start, endDate: end }),
        getEventsByDateRange(user.id, start, end),
      ]);
      if (myRequest !== requestId.current) return;

      // Pendentes primeiro (o que ainda vence), depois os já pagos
      const ordered = [...(txData ?? [])].sort((a, b) => {
        const aPago = a.status === 'PAGO' ? 1 : 0;
        const bPago = b.status === 'PAGO' ? 1 : 0;
        if (aPago !== bPago) return aPago - bPago;
        return aPago
          ? b.data_vencimento.localeCompare(a.data_vencimento)
          : a.data_vencimento.localeCompare(b.data_vencimento);
      });

      setStats(statsData);
      setTransactions(ordered);
      setEvents((evData ?? []).slice(0, 6));
    } catch (err) {
      console.error('Erro ao carregar painel:', err);
    } finally {
      // só a requisição mais recente encerra o loading (inclusive um refresh silencioso que a tenha substituído)
      if (myRequest === requestId.current) setLoading(false);
    }
  }, [user, month]);

  useEffect(() => { load(); }, [load]);

  // Atualiza saldo e lançamentos em tempo real, sem precisar recarregar a página
  useTransactionsRealtime(user?.id, () => load({ silent: true }));

  const isCurrentMonth = month === currentMonth;
  const saldoMes = stats.saldoTotal ?? stats.saldo ?? 0;
  const saldoAnterior = stats.saldoAnterior ?? 0;
  const saldo = stats.saldoAcumulado ?? saldoMes;
  const saldoPositivo = saldo >= 0;

  return (
    <main className="pt-20 pb-28 px-5 max-w-5xl mx-auto">

      {/* ── Navegação de mês: saldo e lançamentos passam de mês em mês ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-1 app-card !rounded-full px-1.5 py-1">
          <button
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            aria-label="Mês anterior"
            className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container active:scale-90 transition"
          >
            <Icon name="chevron_left" style={{ fontSize: 24 }} />
          </button>
          <span className="min-w-[10.5rem] text-center text-sm font-semibold text-on-surface first-letter:uppercase select-none">
            {monthLabel(month)}
          </span>
          <button
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            aria-label="Próximo mês"
            className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container active:scale-90 transition"
          >
            <Icon name="chevron_right" style={{ fontSize: 24 }} />
          </button>
        </div>
        <div className="flex items-center gap-2 ml-auto">
          {!isCurrentMonth && (
            <button
              onClick={() => setMonth(currentMonth)}
              className="text-sm font-semibold text-primary-fixed px-3 h-11 rounded-full bg-primary-fixed/10 active:opacity-60"
            >
              Voltar a hoje
            </button>
          )}
          <button
            onClick={() => setShowChart(true)}
            aria-label="Ver gráfico do fluxo de movimentações"
            className="h-11 px-4 rounded-full bg-primary-fixed text-on-primary flex items-center gap-2 text-sm font-semibold active:scale-95 transition-transform shadow-lg shadow-primary-fixed/30"
          >
            <Icon name="bar_chart" style={{ fontSize: 22 }} />
            <span className="hidden min-[400px]:inline">Gráfico</span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {showChart && (
          <FluxoGrafico month={month} currentMonth={currentMonth} onClose={() => setShowChart(false)} />
        )}
      </AnimatePresence>

      {/* ── Hero: cartão de saldo + receitas/despesas ── */}
      <section className="mb-7 grid grid-cols-1 md:grid-cols-5 gap-4">
        <div className="balance-card md:col-span-3 p-6 min-h-[168px] flex flex-col justify-between gap-6">
          <div className="relative z-10 flex items-start justify-between">
            <p className="text-sm font-medium text-white/80">Saldo acumulado</p>
          </div>
          <div className="relative z-10">
            <h2 className="font-headline font-extrabold tracking-[-0.03em] text-[2rem] sm:text-4xl leading-none">
              {loading ? '...' : formatCurrency(saldo)}
            </h2>
            <div className="flex items-center gap-1.5 mt-3 text-sm text-white/80">
              <Icon name={saldoPositivo ? 'trending_up' : 'trending_down'} style={{ fontSize: 18 }} />
              <span>{saldoPositivo ? 'Saldo positivo previsto' : 'Saldo negativo previsto'}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 mt-4 pt-4 border-t border-white/15 text-xs">
              <div>
                <p className="text-white/70">Veio do mês anterior</p>
                <p className="font-semibold text-sm mt-0.5">{loading ? '...' : formatCurrency(saldoAnterior)}</p>
              </div>
              <div>
                <p className="text-white/70">Resultado do mês</p>
                <p className="font-semibold text-sm mt-0.5">{loading ? '...' : formatCurrency(saldoMes)}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="md:col-span-2 grid grid-cols-2 md:grid-cols-1 gap-4">
          <div className="app-card p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-full bg-success/15 text-success flex items-center justify-center shrink-0">
                <Icon name="south_west" style={{ fontSize: 18 }} />
              </span>
              <span className="text-sm text-on-surface-variant">Receitas</span>
            </div>
            <div>
              <p className="font-headline font-bold text-xl text-success leading-tight">
                {loading ? '...' : formatCurrency(stats.receitasTotal ?? stats.receitas)}
              </p>
              <p className="text-on-surface-variant text-[11px] mt-1">
                Recebido: <span className="text-on-surface font-semibold">{loading ? '...' : formatCurrency(stats.receitas)}</span>
              </p>
            </div>
          </div>
          <div className="app-card p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-full bg-error/15 text-error flex items-center justify-center shrink-0">
                <Icon name="north_east" style={{ fontSize: 18 }} />
              </span>
              <span className="text-sm text-on-surface-variant">Despesas</span>
            </div>
            <div>
              <p className="font-headline font-bold text-xl text-error leading-tight">
                {loading ? '...' : formatCurrency(stats.despesasTotal ?? stats.despesas)}
              </p>
              <p className="text-on-surface-variant text-[11px] mt-1">
                Pago: <span className="text-on-surface font-semibold">{loading ? '...' : formatCurrency(stats.despesas)}</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Acesso rápido ── */}
      <section className="mb-8">
        <SectionTitle>Acesso rápido</SectionTitle>
        <div className="grid grid-cols-4 gap-3">
          <QuickAction icon="remove" label="Despesa" tint="error"   onClick={() => openTransaction('expense')} />
          <QuickAction icon="add"    label="Receita" tint="success" onClick={() => openTransaction('income')} />
          <QuickAction icon="add_task" label="Tarefa" tint="primary" onClick={openTask} />
          <QuickAction icon="smart_toy" label="Agente IA" filled onClick={openAI} />
        </div>
      </section>

      {/* ── Conteúdo principal ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

        {/* Contas e pagamentos */}
        <section className="lg:col-span-7">
          <SectionTitle onClick={() => setTab('financeiro')} action="Ver tudo">Contas e pagamentos</SectionTitle>

          {loading ? (
            <Spinner />
          ) : transactions.length === 0 ? (
            <EmptyState
              icon="payments"
              text={`Nenhum lançamento em ${monthLabel(month, { month: 'long' })}.`}
              actionLabel="Adicionar lançamento"
              onAction={() => openTransaction('expense')}
            />
          ) : (
            <div className="app-card divide-y divide-outline-variant/20 overflow-hidden">
              {transactions.map((t) => {
                const isReceita = t.tipo === 'RECEBER';
                const isPago = t.status === 'PAGO';
                const vence = formatDate(t.data_vencimento);
                const isHoje = vence === 'Hoje';
                return (
                  <div key={t.id} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface-container/60 transition-colors cursor-pointer">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-11 h-11 flex items-center justify-center rounded-full shrink-0 ${isReceita ? 'bg-success/15 text-success' : 'bg-primary-fixed/15 text-primary-fixed'}`}>
                        <Icon name={t.categorias?.icone || (isReceita ? 'add_circle' : 'remove_circle')} style={{ fontSize: 20 }} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-semibold text-on-surface text-sm leading-tight truncate">{t.descricao}</p>
                          {t.anexos?.length > 0 && <Icon name="attach_file" className="text-on-surface-variant/60" style={{ fontSize: 14 }} />}
                        </div>
                        <p className="text-on-surface-variant text-xs mt-0.5 truncate">
                          {t.categorias?.nome || 'Sem categoria'} · <span className={isPago ? 'text-success font-medium' : 'text-on-surface-variant'}>{isPago ? 'Pago' : 'Pendente'}</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <p className={`font-headline font-bold text-sm ${isReceita ? 'text-success' : 'text-on-surface'} ${!isPago ? 'opacity-70' : ''}`}>
                        {isReceita ? '+' : '-'} {formatCurrency(t.valor)}
                      </p>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full ${
                        isHoje ? 'bg-error/15 text-error font-semibold' : 'text-on-surface-variant'
                      }`}>
                        {vence}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Agenda */}
        <section className="lg:col-span-5">
          <SectionTitle
            onClick={() => setTab('agenda')}
            action={monthLabel(month, { month: 'short' }).replace('.', '')}
          >
            Agenda
          </SectionTitle>

          {loading ? (
            <Spinner />
          ) : events.length === 0 ? (
            <EmptyState
              icon="event"
              text={`Sem eventos em ${monthLabel(month, { month: 'long' })}.`}
              actionLabel="Abrir agenda"
              onAction={() => setTab('agenda')}
            />
          ) : (
            <div className="app-card divide-y divide-outline-variant/20 overflow-hidden">
              {events.map((e) => {
                const eventDateStr = e.data_inicio ? e.data_inicio.split('T')[0] : '';
                const relativeDay = formatDate(eventDateStr);
                const isToday = eventDateStr === today;
                const hora = e.horario || (e.data_inicio ? new Date(e.data_inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
                const styles = getEventStyles(e.tipo);

                return (
                  <div key={e.id} className="flex gap-3 px-4 py-3.5 hover:bg-surface-container/60 transition-colors cursor-pointer">
                    <span className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${isToday ? 'bg-primary-fixed' : styles.dot}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-semibold ${isToday ? 'text-primary-fixed' : styles.text}`}>
                          {relativeDay === 'Hoje' ? '' : `${relativeDay} · `}{hora}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {e.tag && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-high text-on-surface-variant leading-none">{e.tag}</span>
                          )}
                          {isToday && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary-fixed text-on-primary leading-none">Hoje</span>
                          )}
                        </div>
                      </div>
                      <h4 className="font-semibold text-sm text-on-surface mt-1 truncate">{e.titulo}</h4>
                      {e.descricao && <p className="text-on-surface-variant text-xs mt-0.5 leading-relaxed line-clamp-2">{e.descricao}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

      </div>
    </main>
  );
};

export default Painel;
