import { useState } from 'react';
import Sheet, { Field } from './Sheet';
import CartaoVisual from './CartaoVisual';
import { BANDEIRAS, EMISSORES, inputCls } from '../lib/cartaoUi';
import { useAuth } from '../contexts/AuthContext';
import { createCartao } from '../lib/cartoes';

const NovoCartao = ({ onClose, onSaved }) => {
  const { user } = useAuth();
  const [emissor, setEmissor] = useState(EMISSORES[0]);
  const [form, setForm] = useState({
    nome: '', bandeira: EMISSORES[0].bandeira, final_cartao: '', limite: '',
    dia_fechamento: '10', dia_vencimento: '17',
    titular: (user?.user_metadata?.full_name || '').toUpperCase(),
  });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const escolher = (e) => { setEmissor(e); set('bandeira', e.bandeira); };

  const preview = {
    ...form,
    nome: form.nome || `Cartão ${emissor.nome}`,
    banco_nome: emissor.nome,
    cor_inicio: emissor.ini,
    cor_fim: emissor.fim,
  };

  const salvar = async (e) => {
    e.preventDefault();
    const limite = parseFloat(String(form.limite).replace(/\./g, '').replace(',', '.'));
    const fecha = parseInt(form.dia_fechamento, 10);
    const vence = parseInt(form.dia_vencimento, 10);
    if (!(limite >= 0)) return setErro('Informe o limite do cartão.');
    if (!(fecha >= 1 && fecha <= 28) || !(vence >= 1 && vence <= 28)) return setErro('Dias de fechamento e vencimento devem ficar entre 1 e 28.');
    if (form.final_cartao && !/^\d{4}$/.test(form.final_cartao)) return setErro('O final do cartão deve ter 4 números.');
    setSalvando(true);
    setErro('');
    try {
      await createCartao(user.id, { ...preview, limite, dia_fechamento: fecha, dia_vencimento: vence });
      onSaved();
    } catch (err) {
      console.error('Erro ao salvar cartão:', err);
      setErro('Não foi possível salvar o cartão. Tente novamente.');
      setSalvando(false);
    }
  };

  return (
    <Sheet title="Novo cartão" subtitle="Cadastre o cartão para acompanhar limite e faturas" onClose={onClose}>
      <form onSubmit={salvar} className="space-y-4">
        <CartaoVisual cartao={preview} className="w-full max-w-[320px] mx-auto" />

        <div>
          <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">Banco / emissor</span>
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
            {EMISSORES.map((e) => (
              <button
                type="button" key={e.nome} onClick={() => escolher(e)}
                aria-pressed={emissor.nome === e.nome}
                className={`shrink-0 flex items-center gap-2 h-10 pl-2 pr-3.5 rounded-full text-sm font-medium border transition-colors ${
                  emissor.nome === e.nome ? 'border-primary-fixed bg-primary-fixed/10 text-on-surface' : 'border-outline-variant/40 text-on-surface-variant'
                }`}
              >
                <span className="w-5 h-5 rounded-full" style={{ background: `linear-gradient(135deg, ${e.ini}, ${e.fim})` }} />
                {e.nome}
              </button>
            ))}
          </div>
        </div>

        <Field label="Apelido do cartão">
          <input className={inputCls} value={form.nome} onChange={(e) => set('nome', e.target.value)} placeholder={`Ex.: ${emissor.nome} Platinum`} maxLength={40} />
        </Field>

        <div>
          <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">Bandeira</span>
          <div className="segmented overflow-x-auto no-scrollbar" role="group" aria-label="Bandeira">
            {BANDEIRAS.map((b) => (
              <button type="button" key={b.id} aria-pressed={form.bandeira === b.id} onClick={() => set('bandeira', b.id)} className="whitespace-nowrap">{b.label}</button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Final (4 dígitos)">
            <input className={inputCls} inputMode="numeric" maxLength={4} value={form.final_cartao}
              onChange={(e) => set('final_cartao', e.target.value.replace(/\D/g, ''))} placeholder="1234" />
          </Field>
          <Field label="Limite (R$)">
            <input className={inputCls} inputMode="decimal" value={form.limite} onChange={(e) => set('limite', e.target.value)} placeholder="5000,00" required />
          </Field>
          <Field label="Fecha no dia" hint="Compras após esse dia vão para a próxima fatura">
            <input className={inputCls} inputMode="numeric" value={form.dia_fechamento} onChange={(e) => set('dia_fechamento', e.target.value.replace(/\D/g, '').slice(0, 2))} />
          </Field>
          <Field label="Vence no dia">
            <input className={inputCls} inputMode="numeric" value={form.dia_vencimento} onChange={(e) => set('dia_vencimento', e.target.value.replace(/\D/g, '').slice(0, 2))} />
          </Field>
        </div>

        <Field label="Nome do titular (no cartão)">
          <input className={inputCls} value={form.titular} onChange={(e) => set('titular', e.target.value.toUpperCase())} maxLength={28} />
        </Field>

        {erro && <p role="alert" className="text-sm text-error px-1">{erro}</p>}

        <button
          type="submit" disabled={salvando}
          className="w-full h-13 py-3.5 rounded-2xl bg-primary-fixed text-on-primary font-bold active:scale-[0.98] transition disabled:opacity-60"
        >
          {salvando ? 'Salvando…' : 'Salvar cartão'}
        </button>
      </form>
    </Sheet>
  );
};

export default NovoCartao;
