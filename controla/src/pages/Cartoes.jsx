import { useState, useEffect, useCallback, useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import Icon from '../components/Icon';
import CartaoVisual from '../components/CartaoVisual';
import Sheet, { Field } from '../components/Sheet';
import { inputCls } from '../lib/cartaoUi';
import NovoCartao from '../components/NovoCartao';
import NovaCompraCartao from '../components/NovaCompraCartao';
import { useAuth } from '../contexts/AuthContext';
import { getCategories, getContas } from '../lib/database';
import {
  getCartoes, getCompras, getFaturasPagas, deleteCartao, deleteCompra, pagarFatura, desfazerPagamento,
  tabelaAusente, statusFatura, datasDaFatura, faturaDaCompra, hojeISO, soma,
} from '../lib/cartoes';

const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
const ddmmaa = (iso) => iso.split('-').reverse().join('/');
const mesCurto = (m) => {
  const s = new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '').replace(' de ', '/');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const mesLongo = (m) => {
  const s = new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const STATUS = {
  PAGA:    { label: 'Paga',    cls: 'bg-success/15 text-success', dot: 'var(--success)' },
  VENCIDA: { label: 'Vencida', cls: 'bg-error/15 text-error',     dot: 'var(--error)' },
  FECHADA: { label: 'Fechada', cls: 'bg-amber-500/15 text-amber-500', dot: '#f5a623' },
  ABERTA:  { label: 'Aberta',  cls: 'bg-primary-fixed/15 text-primary-fixed', dot: 'var(--primary-fixed)' },
  FUTURA:  { label: 'Futura',  cls: 'bg-on-surface/10 text-on-surface-variant', dot: 'var(--on-surface-variant)' },
};

const Spinner = () => (
  <div className="py-24 flex justify-center">
    <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
  </div>
);

const Cartoes = () => {
  const { user } = useAuth();
  const [cartoes, setCartoes] = useState([]);
  const [compras, setCompras] = useState([]);
  const [pagas, setPagas] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [contas, setContas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [setup, setSetup] = useState(false);   // tabelas ainda não criadas no Supabase
  const [falha, setFalha] = useState(false);

  const [cartaoId, setCartaoId] = useState(null);
  const [mes, setMes] = useState(null);
  const [modal, setModal] = useState(null);    // 'cartao' | 'compra' | 'pagar'
  const [pagando, setPagando] = useState(false);
  const [contaId, setContaId] = useState('');

  const carregar = useCallback(async () => {
    if (!user) return;
    try {
      const [c, cp, fp, cats, cts] = await Promise.all([
        getCartoes(user.id), getCompras(user.id), getFaturasPagas(user.id),
        getCategories(user.id, 'expense'), getContas(user.id),
      ]);
      setCartoes(c); setCompras(cp); setPagas(fp); setCategorias(cats); setContas(cts);
      setSetup(false); setFalha(false);
    } catch (err) {
      if (tabelaAusente(err)) setSetup(true);
      else { console.error('Erro ao carregar cartões:', err); setFalha(true); }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { carregar(); }, [carregar]);

  const cartao = cartoes.find((c) => c.id === cartaoId) ?? cartoes[0] ?? null;
  const hoje = hojeISO();

  // Faturas do cartão selecionado
  const dados = useMemo(() => {
    if (!cartao) return null;
    const doCartao = compras.filter((c) => c.cartao_id === cartao.id);
    const pagasDoCartao = new Map(pagas.filter((p) => p.cartao_id === cartao.id).map((p) => [p.mes, p]));
    const aberta = faturaDaCompra(cartao, hoje);
    const meses = [...new Set([...doCartao.map((c) => c.fatura_mes), aberta])].sort();
    const faturas = meses.map((m) => {
      const itens = doCartao.filter((c) => c.fatura_mes === m);
      const paga = pagasDoCartao.get(m);
      return { mes: m, itens, total: soma(itens), paga, status: statusFatura(cartao, m, !!paga, hoje) };
    });
    const usado = soma(faturas.filter((f) => !f.paga).flatMap((f) => f.itens));
    return { faturas, aberta, usado };
  }, [cartao, compras, pagas, hoje]);

  const mesAtivo = mes && dados?.faturas.some((f) => f.mes === mes) ? mes : dados?.aberta;
  const fatura = dados?.faturas.find((f) => f.mes === mesAtivo);
  const catPorId = useMemo(() => new Map(categorias.map((c) => [String(c.id), c])), [categorias]);

  const escolherCartao = (id) => { setCartaoId(id); setMes(null); };

  const abrirPagamento = () => {
    setContaId(contas.find((c) => c.padrao)?.id ?? contas[0]?.id ?? '');
    setModal('pagar');
  };
  const confirmarPagamento = async () => {
    setPagando(true);
    try {
      await pagarFatura(user.id, cartao, fatura.mes, fatura.total, contaId);
      await carregar();
      setModal(null);
    } catch (err) {
      console.error('Erro ao pagar fatura:', err);
      alert('Não foi possível registrar o pagamento. Tente novamente.');
    } finally {
      setPagando(false);
    }
  };
  const desfazer = async () => {
    if (!confirm('Desfazer o pagamento desta fatura? A despesa gerada será removida.')) return;
    try { await desfazerPagamento(fatura.paga); await carregar(); }
    catch (err) { console.error(err); alert('Não foi possível desfazer o pagamento.'); }
  };
  const excluirCompra = async (c) => {
    if (!confirm(`Excluir "${c.descricao}"${c.total_parcelas > 1 ? ` (${c.parcela}/${c.total_parcelas})` : ''}?`)) return;
    try { await deleteCompra(c.id); await carregar(); }
    catch (err) { console.error(err); alert('Não foi possível excluir a compra.'); }
  };
  const excluirCartao = async () => {
    if (!confirm(`Excluir o cartão "${cartao.nome}" e todas as compras e faturas dele?`)) return;
    try { await deleteCartao(cartao.id); setCartaoId(null); setMes(null); await carregar(); }
    catch (err) { console.error(err); alert('Não foi possível excluir o cartão.'); }
  };

  if (loading) return <main className="pt-20 pb-28 px-5 max-w-5xl mx-auto"><Spinner /></main>;

  if (setup) {
    return (
      <main className="pt-20 pb-28 px-5 max-w-5xl mx-auto">
        <div className="app-card p-6 text-center mt-6">
          <Icon name="build_circle" className="text-primary-fixed mb-2" style={{ fontSize: 44 }} />
          <h2 className="font-headline font-bold text-lg">Falta ativar os cartões no banco de dados</h2>
          <p className="text-sm text-on-surface-variant mt-2 max-w-md mx-auto">
            As tabelas de cartões ainda não foram criadas no Supabase. Rode o arquivo{' '}
            <code className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface">cartoes_schema.sql</code>{' '}
            no SQL Editor do Supabase (uma única vez) e recarregue esta página.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="pt-20 pb-28 px-5 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="font-headline font-bold text-2xl leading-tight">Cartões</h1>
          <p className="text-sm text-on-surface-variant">Limite e faturas</p>
        </div>
        {cartoes.length > 0 && (
          <button
            onClick={() => setModal('cartao')}
            className="h-11 px-4 rounded-full bg-primary-fixed text-on-primary flex items-center gap-1.5 text-sm font-semibold active:scale-95 transition-transform shadow-lg shadow-primary-fixed/30"
          >
            <Icon name="add" style={{ fontSize: 22 }} />
            <span className="hidden min-[400px]:inline">Novo cartão</span>
          </button>
        )}
      </div>

      {falha && <p role="alert" className="text-sm text-error mb-3">Não foi possível carregar seus cartões. Tente recarregar a página.</p>}

      {cartoes.length === 0 ? (
        <div className="app-card border border-dashed border-outline-variant/40 py-14 px-6 text-center">
          <Icon name="credit_card" className="text-on-surface-variant/50 mb-2" style={{ fontSize: 44 }} />
          <p className="font-semibold">Nenhum cartão cadastrado</p>
          <p className="text-sm text-on-surface-variant mt-1">Cadastre um cartão para controlar limite e faturas.</p>
          <button onClick={() => setModal('cartao')} className="mt-4 h-11 px-5 rounded-full bg-primary-fixed text-on-primary text-sm font-semibold active:scale-95 transition-transform">
            Cadastrar cartão
          </button>
        </div>
      ) : (
        <>
          {/* Carrossel de cartões */}
          <div className="flex gap-4 overflow-x-auto snap-x snap-mandatory -mx-5 px-5 pb-4 no-scrollbar">
            {cartoes.map((c) => (
              <button
                key={c.id} onClick={() => escolherCartao(c.id)} aria-pressed={cartao.id === c.id}
                aria-label={`Cartão ${c.nome}`}
                className={`snap-center shrink-0 w-[min(78vw,320px)] rounded-[22px] transition-all duration-300 text-left ${
                  cartao.id === c.id ? 'ring-2 ring-primary-fixed ring-offset-2 ring-offset-background scale-100' : 'opacity-70 scale-[0.97]'
                }`}
              >
                <CartaoVisual cartao={c} className="w-full" />
              </button>
            ))}
          </div>

          <div className="lg:grid lg:grid-cols-12 lg:gap-8 mt-2">
            {/* Limite */}
            <section className="lg:col-span-5 mb-6">
              <div className="app-card p-5">
                <div className="flex items-baseline justify-between">
                  <p className="text-sm text-on-surface-variant">Limite disponível</p>
                  <p className="text-xs text-on-surface-variant">de {moeda(cartao.limite)}</p>
                </div>
                <p className="font-headline font-extrabold text-3xl mt-1 tracking-tight">{moeda(Math.max(cartao.limite - dados.usado, 0))}</p>
                <div className="h-2.5 rounded-full bg-surface-container mt-3 overflow-hidden" role="progressbar"
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(dados.usado / (cartao.limite || 1), 1) * 100)}>
                  <div className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min((dados.usado / (cartao.limite || 1)) * 100, 100)}%`,
                      background: dados.usado / (cartao.limite || 1) > 0.85 ? 'var(--error)' : 'var(--primary-fixed)',
                    }} />
                </div>
                <div className="flex justify-between text-xs text-on-surface-variant mt-2">
                  <span>Usado: <b className="text-on-surface">{moeda(dados.usado)}</b></span>
                  <span>{Math.round((dados.usado / (cartao.limite || 1)) * 100)}%</span>
                </div>
                <div className="grid grid-cols-2 gap-3 mt-4 pt-4 border-t border-outline-variant/25 text-sm">
                  <div>
                    <p className="text-xs text-on-surface-variant">Fecha todo dia</p>
                    <p className="font-semibold">{cartao.dia_fechamento}</p>
                  </div>
                  <div>
                    <p className="text-xs text-on-surface-variant">Vence todo dia</p>
                    <p className="font-semibold">{cartao.dia_vencimento}</p>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setModal('compra')}
                className="w-full mt-3 h-12 rounded-2xl bg-primary-fixed/12 text-primary-fixed font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                <Icon name="add_shopping_cart" style={{ fontSize: 22 }} /> Nova compra no cartão
              </button>
              <button onClick={excluirCartao} className="w-full mt-2 h-10 text-xs text-on-surface-variant hover:text-error transition-colors">
                Excluir este cartão
              </button>
            </section>

            {/* Faturas */}
            <section className="lg:col-span-7">
              <h2 className="font-headline font-bold text-lg mb-3 px-1">Faturas</h2>

              <div className="flex gap-2 overflow-x-auto -mx-5 px-5 pb-3 no-scrollbar" role="tablist" aria-label="Faturas">
                {dados.faturas.map((f) => (
                  <button
                    key={f.mes} role="tab" aria-selected={f.mes === mesAtivo} onClick={() => setMes(f.mes)}
                    className={`shrink-0 min-w-[92px] rounded-2xl px-3.5 py-2.5 text-left border transition-colors ${
                      f.mes === mesAtivo ? 'border-primary-fixed bg-primary-fixed/10' : 'border-transparent bg-surface-container-low'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                      <span className="w-2 h-2 rounded-full" style={{ background: STATUS[f.status].dot }} />
                      {mesCurto(f.mes)}
                    </span>
                    <span className="block font-headline font-bold text-sm mt-0.5">{moeda(f.total)}</span>
                  </button>
                ))}
              </div>

              {fatura && (
                <div className="app-card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm text-on-surface-variant">Fatura de {mesLongo(fatura.mes)}</p>
                      <p className="font-headline font-extrabold text-3xl mt-1 tracking-tight">{moeda(fatura.total)}</p>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-semibold ${STATUS[fatura.status].cls}`}>
                      {STATUS[fatura.status].label}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mt-4 text-xs text-on-surface-variant">
                    <div className="rounded-xl bg-surface-container px-3 py-2">
                      Fecha em <b className="block text-sm text-on-surface">{ddmmaa(datasDaFatura(cartao, fatura.mes).fechamento)}</b>
                    </div>
                    <div className="rounded-xl bg-surface-container px-3 py-2">
                      Vence em <b className="block text-sm text-on-surface">{ddmmaa(datasDaFatura(cartao, fatura.mes).vencimento)}</b>
                    </div>
                  </div>

                  {fatura.paga ? (
                    <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-success/10 px-3.5 py-2.5 text-sm">
                      <span className="text-success font-medium flex items-center gap-1.5">
                        <Icon name="check_circle" style={{ fontSize: 20 }} /> Paga em {ddmmaa(fatura.paga.pago_em)}
                      </span>
                      <button onClick={desfazer} className="text-xs text-on-surface-variant underline">Desfazer</button>
                    </div>
                  ) : fatura.total > 0 && fatura.status !== 'FUTURA' && (
                    <button onClick={abrirPagamento}
                      className="w-full mt-4 h-12 rounded-2xl bg-primary-fixed text-on-primary font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition">
                      <Icon name="payments" style={{ fontSize: 22 }} /> Pagar fatura
                    </button>
                  )}

                  <h3 className="font-semibold text-sm mt-5 mb-1 px-0.5">Compras da fatura ({fatura.itens.length})</h3>
                  {fatura.itens.length === 0 ? (
                    <p className="text-sm text-on-surface-variant py-6 text-center">Nenhuma compra nesta fatura.</p>
                  ) : (
                    <ul className="divide-y divide-outline-variant/20">
                      {[...fatura.itens].sort((a, b) => b.data_compra.localeCompare(a.data_compra)).map((c) => {
                        const cat = catPorId.get(String(c.categoria_id));
                        return (
                          <li key={c.id} className="flex items-center gap-3 py-3">
                            <span className="w-10 h-10 rounded-full bg-primary-fixed/12 text-primary-fixed flex items-center justify-center shrink-0">
                              <Icon name={cat?.icone || 'shopping_bag'} style={{ fontSize: 20 }} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold truncate">{c.descricao}</p>
                              <p className="text-xs text-on-surface-variant truncate">
                                {ddmm(c.data_compra)} · {cat?.nome || 'Sem categoria'}
                                {c.total_parcelas > 1 && <> · <span className="text-primary-fixed font-medium">{c.parcela}/{c.total_parcelas}</span></>}
                              </p>
                            </div>
                            <p className="font-headline font-bold text-sm shrink-0">{moeda(c.valor)}</p>
                            {!fatura.paga && (
                              <button onClick={() => excluirCompra(c)} aria-label={`Excluir ${c.descricao}`}
                                className="w-8 h-8 rounded-full text-on-surface-variant/60 hover:text-error flex items-center justify-center shrink-0">
                                <Icon name="delete" style={{ fontSize: 18 }} />
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <AnimatePresence>
        {modal === 'cartao' && (
          <NovoCartao onClose={() => setModal(null)} onSaved={async () => { await carregar(); setModal(null); }} />
        )}
        {modal === 'compra' && cartao && (
          <NovaCompraCartao cartao={cartao} onClose={() => setModal(null)}
            onSaved={async (faturaMes) => { await carregar(); setMes(faturaMes); setModal(null); }} />
        )}
        {modal === 'pagar' && cartao && fatura && (
          <Sheet title="Pagar fatura" subtitle={`${cartao.nome} · ${mesLongo(fatura.mes)}`} onClose={() => setModal(null)}>
            <div className="space-y-4">
              <div className="rounded-2xl bg-surface-container px-4 py-4 text-center">
                <p className="text-xs text-on-surface-variant">Valor da fatura</p>
                <p className="font-headline font-extrabold text-3xl mt-1">{moeda(fatura.total)}</p>
              </div>
              <Field label="Pagar com a conta" hint="O pagamento entra como despesa paga e reduz o saldo da conta.">
                <select className={inputCls} value={contaId} onChange={(e) => setContaId(e.target.value)}>
                  <option value="">Sem conta específica</option>
                  {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </Field>
              <button onClick={confirmarPagamento} disabled={pagando}
                className="w-full py-3.5 rounded-2xl bg-primary-fixed text-on-primary font-bold active:scale-[0.98] transition disabled:opacity-60">
                {pagando ? 'Registrando…' : 'Confirmar pagamento'}
              </button>
            </div>
          </Sheet>
        )}
      </AnimatePresence>
    </main>
  );
};

export default Cartoes;
