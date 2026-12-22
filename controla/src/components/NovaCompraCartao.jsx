import { useState, useEffect, useMemo } from 'react';
import Sheet, { Field } from './Sheet';
import { inputCls } from '../lib/cartaoUi';
import { useAuth } from '../contexts/AuthContext';
import { getCategories } from '../lib/database';
import { createCompra, faturaDaCompra, datasDaFatura, hojeISO } from '../lib/cartoes';

const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mesLabel = (m) => {
  const s = new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const NovaCompraCartao = ({ cartao, onClose, onSaved }) => {
  const { user } = useAuth();
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [data, setData] = useState(hojeISO());
  const [categoriaId, setCategoriaId] = useState('');
  const [parcelas, setParcelas] = useState(1);
  const [categorias, setCategorias] = useState([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let cancelled = false;
    getCategories(user.id, 'expense')
      .then((c) => { if (!cancelled) setCategorias(c); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user.id]);

  const valorNum = parseFloat(String(valor).replace(/\./g, '').replace(',', '.')) || 0;
  const fatura = useMemo(() => (data ? faturaDaCompra(cartao, data) : null), [cartao, data]);

  const salvar = async (e) => {
    e.preventDefault();
    if (!descricao.trim()) return setErro('Descreva a compra.');
    if (!(valorNum > 0)) return setErro('Informe um valor maior que zero.');
    if (!data) return setErro('Informe a data da compra.');
    setSalvando(true);
    setErro('');
    try {
      await createCompra(user.id, cartao, { descricao: descricao.trim(), valor: valorNum, data, categoriaId, parcelas });
      onSaved(fatura);
    } catch (err) {
      console.error('Erro ao salvar compra:', err);
      setErro('Não foi possível salvar a compra. Tente novamente.');
      setSalvando(false);
    }
  };

  return (
    <Sheet title="Nova compra no cartão" subtitle={cartao.nome} onClose={onClose}>
      <form onSubmit={salvar} className="space-y-4">
        <Field label="Valor total (R$)">
          <input className={`${inputCls} !h-14 font-headline font-bold text-xl`} inputMode="decimal" autoFocus
            value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" required />
        </Field>
        <Field label="Descrição">
          <input className={inputCls} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Supermercado, Notebook…" maxLength={60} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Data da compra">
            <input type="date" className={inputCls} value={data} onChange={(e) => setData(e.target.value)} required />
          </Field>
          <Field label="Parcelas">
            <select className={inputCls} value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>{n === 1 ? 'À vista' : `${n}x ${moeda(valorNum / n)}`}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Categoria">
          <select className={inputCls} value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
            <option value="">Sem categoria</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </Field>

        {fatura && (
          <div className="flex items-start gap-3 rounded-2xl bg-primary-fixed/10 px-4 py-3 text-sm">
            <span className="material-symbols-outlined text-primary-fixed" style={{ fontSize: 22 }}>receipt_long</span>
            <p className="text-on-surface-variant">
              Cai na fatura de <b className="text-on-surface">{mesLabel(fatura)}</b>, que vence em{' '}
              <b className="text-on-surface">{datasDaFatura(cartao, fatura).vencimento.split('-').reverse().join('/')}</b>
              {parcelas > 1 && <>; as demais parcelas seguem nas faturas seguintes.</>}
            </p>
          </div>
        )}

        {erro && <p role="alert" className="text-sm text-error px-1">{erro}</p>}

        <button type="submit" disabled={salvando}
          className="w-full py-3.5 rounded-2xl bg-primary-fixed text-on-primary font-bold active:scale-[0.98] transition disabled:opacity-60">
          {salvando ? 'Salvando…' : 'Lançar no cartão'}
        </button>
      </form>
    </Sheet>
  );
};

export default NovaCompraCartao;
