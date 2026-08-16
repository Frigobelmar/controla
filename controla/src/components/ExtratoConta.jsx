import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Icon from './Icon';
import { BancoBadge, BANCOS } from './GerenciarContas';
import { useAuth } from '../contexts/AuthContext';
import { getTransactions, updateConta } from '../lib/database';
import { formatDate } from '../lib/utils';

const filters = ['Todos', 'Pago', 'Pendente'];

const ExtratoConta = ({ conta, onClose, onUpdated }) => {
  const { user } = useAuth();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('Todos');

  const [saldoAtual, setSaldoAtual] = useState(conta?.saldo ?? 0);
  const [editSaldo, setEditSaldo] = useState(false);
  const [novoSaldoInput, setNovoSaldoInput] = useState('');
  const [savingSaldo, setSavingSaldo] = useState(false);
  const [erroSaldo, setErroSaldo] = useState('');

  useEffect(() => {
    setSaldoAtual(conta?.saldo ?? 0);
  }, [conta?.saldo]);

  useEffect(() => {
    if (!user || !conta) return;
    setLoading(true);
    getTransactions(user.id, { contaId: conta.id, status })
      .then(setTransactions)
      .catch(err => console.error('Erro ao carregar extrato:', err))
      .finally(() => setLoading(false));
  }, [user, conta, status]);

  const formatCurrency = (v) =>
    Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const abrirEdicaoSaldo = () => {
    setNovoSaldoInput(String(saldoAtual.toFixed(2)).replace('.', ','));
    setErroSaldo('');
    setEditSaldo(true);
  };

  const handleSalvarSaldo = async () => {
    const novo = parseFloat(novoSaldoInput.replace(/\./g, '').replace(',', '.'));
    if (isNaN(novo)) {
      setErroSaldo('Digite um valor válido.');
      return;
    }
    setSavingSaldo(true);
    setErroSaldo('');
    try {
      // saldo = saldo_inicial + entradas - saidas → recalcula o saldo_inicial
      // para que o saldo exibido passe a bater com o valor informado.
      const novoSaldoInicial = novo - (conta.entradas || 0) + (conta.saidas || 0);
      await updateConta(conta.id, { saldo_inicial: novoSaldoInicial });
      setSaldoAtual(novo);
      setEditSaldo(false);
      onUpdated?.();
    } catch (err) {
      setErroSaldo(err.message || 'Erro ao atualizar o saldo.');
    } finally {
      setSavingSaldo(false);
    }
  };

  if (!conta) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        />

        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          transition={{ type: 'spring', stiffness: 300, damping: 28 }}
          className="relative w-full sm:max-w-lg h-[85vh] sm:h-[80vh] bg-surface rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col"
        >
          {/* Header */}
          <div className="p-6 border-b border-outline-variant/10 bg-surface-container-low shrink-0">
            <div className="flex items-center gap-3 mb-4">
              <BancoBadge
                logoKey={BANCOS.find(b => b.nome === conta.banco_nome || b.codigo === conta.banco_codigo)?.logoKey}
                cor={conta.banco_cor || '#6B7280'}
                banco={{ sigla: conta.banco_nome?.slice(0, 2).toUpperCase() ?? '??' }}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <p className="font-headline font-bold text-on-surface text-lg truncate">{conta.nome}</p>
                <p className="text-on-surface-variant text-xs">{conta.banco_nome || conta.tipo}</p>
              </div>
              <button
                onClick={onClose}
                className="p-2 rounded-full hover:bg-surface-container-highest text-on-surface-variant transition-colors shrink-0"
              >
                <Icon name="close" className="text-xl" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="p-3 rounded-xl bg-surface-container relative">
                <div className="flex items-center justify-between mb-0.5">
                  <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant">Saldo</p>
                  {!editSaldo && (
                    <button
                      onClick={abrirEdicaoSaldo}
                      title="Ajustar saldo da conta"
                      className="text-on-surface-variant hover:text-primary-fixed transition-colors -mr-1"
                    >
                      <Icon name="edit" className="text-[13px]" />
                    </button>
                  )}
                </div>

                {editSaldo ? (
                  <div className="flex items-center gap-1">
                    <span className="text-on-surface-variant text-xs shrink-0">R$</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={novoSaldoInput}
                      onChange={(e) => setNovoSaldoInput(e.target.value.replace(/[^\d,.-]/g, ''))}
                      onKeyDown={(e) => e.key === 'Enter' && handleSalvarSaldo()}
                      autoFocus
                      disabled={savingSaldo}
                      className="w-full min-w-0 bg-transparent border-b border-primary-fixed text-on-surface font-headline font-bold text-sm outline-none disabled:opacity-50"
                    />
                    <button
                      onClick={handleSalvarSaldo}
                      disabled={savingSaldo}
                      className="text-primary-fixed shrink-0 disabled:opacity-50"
                    >
                      {savingSaldo ? (
                        <div className="w-3.5 h-3.5 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
                      ) : (
                        <Icon name="check" className="text-base" />
                      )}
                    </button>
                    <button
                      onClick={() => setEditSaldo(false)}
                      disabled={savingSaldo}
                      className="text-on-surface-variant shrink-0"
                    >
                      <Icon name="close" className="text-base" />
                    </button>
                  </div>
                ) : (
                  <p className={`font-headline font-bold text-sm ${saldoAtual >= 0 ? 'text-primary-fixed' : 'text-error'}`}>
                    {formatCurrency(saldoAtual)}
                  </p>
                )}

                {erroSaldo && (
                  <p className="text-error text-[9px] mt-1 leading-tight">{erroSaldo}</p>
                )}
              </div>
              <div className="p-3 rounded-xl bg-surface-container">
                <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant mb-0.5">Entradas</p>
                <p className="font-headline font-bold text-sm text-primary-fixed">{formatCurrency(conta.entradas)}</p>
              </div>
              <div className="p-3 rounded-xl bg-surface-container">
                <p className="font-label text-[9px] uppercase tracking-widest text-on-surface-variant mb-0.5">Saídas</p>
                <p className="font-headline font-bold text-sm text-error">{formatCurrency(conta.saidas)}</p>
              </div>
            </div>
          </div>

          {/* Filtro de status */}
          <div className="px-6 pt-4 shrink-0">
            <div className="inline-flex bg-surface-container-high/50 p-1 rounded-xl border border-outline-variant/10">
              {filters.map((f) => (
                <button
                  key={f}
                  onClick={() => setStatus(f)}
                  className={`px-3.5 py-1 rounded-lg font-label text-[10px] uppercase tracking-widest transition-all ${
                    status === f
                      ? 'bg-primary-fixed text-on-primary font-bold shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Lista de transações */}
          <div className="flex-1 overflow-y-auto p-6 space-y-1.5">
            {loading ? (
              <div className="py-16 flex justify-center">
                <div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" />
              </div>
            ) : transactions.length === 0 ? (
              <div className="py-16 text-center bg-surface-container-low rounded-xl border border-dashed border-outline-variant/20">
                <Icon name="receipt_long" className="text-on-surface-variant/40 text-4xl mb-3" />
                <p className="text-on-surface-variant text-sm">Nenhum lançamento nesta conta.</p>
              </div>
            ) : (
              transactions.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between p-3 bg-surface-container-low rounded-lg"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className={`w-9 h-9 flex items-center justify-center rounded-lg shrink-0 ${
                      t.tipo === 'RECEBER'
                        ? 'bg-primary-fixed/10 text-primary-fixed'
                        : 'bg-error/10 text-error'
                    }`}>
                      <Icon name={t.categorias?.icone || (t.tipo === 'RECEBER' ? 'add_circle' : 'remove_circle')} className="text-[17px]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-body font-semibold text-on-surface text-sm truncate">{t.descricao}</p>
                        {t.status === 'PAGO' && (
                          <span className="shrink-0 text-[9px] font-bold uppercase tracking-widest bg-primary-fixed/10 text-primary-fixed px-1.5 py-0.5 rounded-md">Pago</span>
                        )}
                      </div>
                      <p className="text-on-surface-variant text-xs">
                        {t.categorias?.nome || 'Sem categoria'} · {formatDate(t.data_vencimento)}
                      </p>
                    </div>
                  </div>
                  <p className={`font-headline font-bold text-sm shrink-0 ml-3 ${
                    t.tipo === 'RECEBER' ? 'text-primary-fixed' : 'text-error'
                  } ${t.status === 'PAGO' ? '' : 'opacity-60'}`}>
                    {t.tipo === 'RECEBER' ? '+' : '-'} {formatCurrency(t.valor)}
                  </p>
                </div>
              ))
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default ExtratoConta;
