import { useState, useEffect, useCallback } from 'react';
import Icon from '../components/Icon';
import { getIAConfig, salvarIAConfig, testarIA, funcaoAusente, acessoNegado } from '../lib/admin';

const PROVEDORES = [
  {
    id: 'anthropic', nome: 'Claude (Anthropic)', icon: 'auto_awesome',
    chaveCampo: 'chaveAnthropic', modeloCampo: 'modeloAnthropic', modeloPadrao: 'claude-sonnet-5-5',
    modelos: [
      ['claude-sonnet-5-5', 'Claude Sonnet 5.5 — equilibrado (recomendado)'],
      ['claude-haiku-5-5', 'Claude Haiku 5.5 — mais rápido e barato'],
      ['claude-opus-5-5', 'Claude Opus 5.5 — mais capaz'],
      ['claude-fable-5-2', 'Claude Fable 5.2'],
    ],
    dica: 'Chave da API em console.anthropic.com (começa com sk-ant-).',
  },
  {
    id: 'gemini', nome: 'Gemini (Google)', icon: 'diamond',
    chaveCampo: 'chaveGemini', modeloCampo: 'modeloGemini', modeloPadrao: 'gemini-2.5-flash',
    modelos: [
      ['gemini-2.5-flash', 'Gemini 2.5 Flash — rápido (recomendado, testado)'],
      ['gemini-2.5-flash-lite', 'Gemini 2.5 Flash-Lite — mais barato'],
      ['gemini-2.5-pro', 'Gemini 2.5 Pro — mais capaz'],
      ['gemini-2.0-flash', 'Gemini 2.0 Flash'],
      ['gemini-flash-latest', 'Gemini Flash (apelido, pode oscilar)'],
    ],
    dica: 'Chave da API em aistudio.google.com (começa com AIza).',
  },
];

const OUTRO = '__outro__';
const inputCls = 'w-full h-12 bg-surface-container border border-transparent rounded-2xl px-4 text-on-surface outline-none focus:border-primary-fixed transition-colors';

const AdminIA = () => {
  const [cfg, setCfg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(null); // 'setup' | 'negado' | 'falha'
  const [form, setForm] = useState({ provider: 'anthropic', chaveAnthropic: '', chaveGemini: '', modeloAnthropic: 'claude-sonnet-5-5', modeloGemini: 'gemini-2.5-flash', liberadoTodos: true });
  const [outroModelo, setOutroModelo] = useState({ anthropic: false, gemini: false }); // "Outro (digitar)" escolhido
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [msg, setMsg] = useState(null);       // { tipo: 'ok' | 'erro', texto }
  const [teste, setTeste] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const c = await getIAConfig();
      setCfg(c);
      if (c) {
        setForm((f) => ({
          ...f, provider: c.provider, liberadoTodos: c.liberado_todos,
          modeloAnthropic: c.modelo_anthropic || 'claude-sonnet-5-5', modeloGemini: c.modelo_gemini || 'gemini-2.5-flash',
        }));
      }
      setErro(null);
    } catch (err) {
      if (funcaoAusente(err)) setErro('setup');
      else if (acessoNegado(err)) setErro('negado');
      else { console.error('Erro ao carregar a configuração da IA:', err); setErro('falha'); }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const set = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }));
  const escolherModelo = (p, valor) => {
    if (valor === OUTRO) { setOutroModelo((o) => ({ ...o, [p.id]: true })); set(p.modeloCampo, ''); }
    else { setOutroModelo((o) => ({ ...o, [p.id]: false })); set(p.modeloCampo, valor); }
  };

  const salvar = async (extra = {}) => {
    setSalvando(true); setMsg(null); setTeste(null);
    try {
      await salvarIAConfig({ ...form, ...extra });
      setForm((f) => ({ ...f, chaveAnthropic: '', chaveGemini: '' }));
      await carregar();
      setMsg({ tipo: 'ok', texto: extra.remover ? 'Chave removida.' : 'Configuração salva.' });
    } catch (err) {
      console.error(err);
      setMsg({ tipo: 'erro', texto: `Não foi possível salvar: ${err.message || 'erro desconhecido'}` });
    } finally {
      setSalvando(false);
    }
  };

  const testar = async () => {
    setTestando(true); setTeste(null); setMsg(null);
    try {
      setTeste(await testarIA());
    } catch (err) {
      setTeste({ ok: false, erro: err.message });
    } finally {
      setTestando(false);
    }
  };

  if (loading) {
    return <div className="py-24 flex justify-center"><div className="w-8 h-8 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" /></div>;
  }
  if (erro === 'setup') {
    return (
      <div className="app-card p-6 text-center">
        <Icon name="build_circle" className="text-primary-fixed mb-2" style={{ fontSize: 44 }} />
        <h2 className="font-headline font-bold text-lg">Falta ativar este recurso no banco</h2>
        <p className="text-sm text-on-surface-variant mt-2 max-w-md mx-auto">
          Rode o arquivo <code className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface">admin_extras.sql</code> no SQL Editor do Supabase
          e recarregue esta página.
        </p>
      </div>
    );
  }
  if (erro) {
    return <p role="alert" className="text-sm text-error">{erro === 'negado' ? 'Esta área é só para administradores.' : 'Não foi possível carregar a configuração. Tente atualizar.'}</p>;
  }

  const temChave = (id) => (id === 'gemini' ? cfg?.gemini_configurada : cfg?.anthropic_configurada);
  const finalChave = (id) => (id === 'gemini' ? cfg?.gemini_final : cfg?.anthropic_final);

  return (
    <div className="grid gap-4 max-w-3xl">
      <div className="app-card p-5">
        <div className="flex items-start gap-3">
          <Icon name="smart_toy" className="text-primary-fixed" style={{ fontSize: 28 }} />
          <div>
            <h2 className="font-headline font-bold text-lg leading-tight">Agente IA financeiro</h2>
            <p className="text-sm text-on-surface-variant mt-1">
              Cadastre a chave do provedor que o agente vai usar. A chave fica guardada no banco, fora do alcance do navegador dos usuários:
              depois de salva, só os 4 últimos caracteres aparecem aqui.
            </p>
          </div>
        </div>
      </div>

      {PROVEDORES.map((p) => {
        const ativo = form.provider === p.id;
        return (
          <section key={p.id} className={`app-card p-5 border-2 transition-colors ${ativo ? 'border-primary-fixed' : 'border-transparent'}`} aria-label={p.nome}>
            <div className="flex items-center gap-3">
              <Icon name={p.icon} className={ativo ? 'text-primary-fixed' : 'text-on-surface-variant'} style={{ fontSize: 24 }} />
              <h3 className="font-headline font-bold flex-1">{p.nome}</h3>
              <button type="button" role="radio" aria-checked={ativo} onClick={() => set('provider', p.id)}
                className={`h-8 px-3 rounded-full text-xs font-semibold border transition-colors ${ativo ? 'bg-primary-fixed text-on-primary border-primary-fixed' : 'border-outline-variant/40 text-on-surface-variant'}`}>
                {ativo ? 'Em uso' : 'Usar este'}
              </button>
            </div>

            <p className="mt-3 text-xs flex items-center gap-1.5">
              {temChave(p.id) ? (
                <><Icon name="key" className="text-success" style={{ fontSize: 16 }} /><span className="text-success font-semibold">Chave cadastrada</span><span className="text-on-surface-variant">· termina em ••••{finalChave(p.id)}</span></>
              ) : (
                <><Icon name="key_off" className="text-on-surface-variant" style={{ fontSize: 16 }} /><span className="text-on-surface-variant">Nenhuma chave cadastrada</span></>
              )}
            </p>

            <label className="block mt-3">
              <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">{temChave(p.id) ? 'Trocar a chave (deixe em branco para manter)' : 'Chave da API'}</span>
              <input type="password" name={`chave-${p.id}`} autoComplete="new-password" spellCheck={false}
                value={form[p.chaveCampo]} onChange={(e) => set(p.chaveCampo, e.target.value)} placeholder="Cole a chave aqui" className={inputCls} />
              <span className="block text-[11px] text-on-surface-variant/80 mt-1 ml-1">{p.dica}</span>
            </label>

            {(() => {
              const valor = form[p.modeloCampo];
              const custom = outroModelo[p.id] || (valor && !p.modelos.some(([id]) => id === valor));
              return (
                <div className="mt-3">
                  <label className="block">
                    <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">Modelo</span>
                    <select value={custom ? OUTRO : valor} onChange={(e) => escolherModelo(p, e.target.value)} className={inputCls}>
                      {p.modelos.map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
                      <option value={OUTRO}>Outro (digitar o nome)…</option>
                    </select>
                  </label>
                  {custom && (
                    <input value={valor} onChange={(e) => set(p.modeloCampo, e.target.value)} placeholder={p.modeloPadrao} spellCheck={false}
                      aria-label="Nome do modelo" className={`${inputCls} mt-2`} />
                  )}
                  <span className="block text-[11px] text-on-surface-variant/80 mt-1 ml-1">Depois de salvar, use "Testar conexão" para validar o modelo.</span>
                </div>
              );
            })()}

            {temChave(p.id) && (
              <button type="button" disabled={salvando}
                onClick={() => { if (confirm(`Remover a chave do ${p.nome}? O agente deixa de funcionar com este provedor.`)) salvar({ remover: p.id }); }}
                className="mt-3 text-xs font-semibold text-error flex items-center gap-1.5 disabled:opacity-60">
                <Icon name="delete" style={{ fontSize: 16 }} /> Remover chave
              </button>
            )}
          </section>
        );
      })}

      <section className="app-card p-5">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <h3 className="font-headline font-bold">Liberar para todos os usuários</h3>
            <p className="text-xs text-on-surface-variant mt-1">
              {form.liberadoTodos ? 'Todos os usuários do Controla+ podem usar o Agente IA.' : 'Só os administradores podem usar o Agente IA.'}
            </p>
          </div>
          <button type="button" role="switch" aria-checked={form.liberadoTodos} aria-label="Liberar o agente para todos os usuários"
            onClick={() => set('liberadoTodos', !form.liberadoTodos)}
            className={`relative w-14 h-8 rounded-full shrink-0 transition-colors ${form.liberadoTodos ? 'bg-primary-fixed' : 'bg-surface-container-highest'}`}>
            <span className={`absolute top-1 left-1 w-6 h-6 rounded-full bg-white shadow transition-transform ${form.liberadoTodos ? 'translate-x-6' : ''}`} />
          </button>
        </div>
      </section>

      <p className="text-xs text-on-surface-variant px-1 flex gap-2">
        <Icon name="shield" style={{ fontSize: 16 }} className="shrink-0" />
        Plano B automático: se o modelo escolhido estiver sobrecarregado, o agente tenta sozinho outro modelo do mesmo provedor e, se você cadastrou a chave dos dois provedores, o outro provedor. Cadastre as duas chaves para ter mais segurança.
      </p>

      {msg && <p role="status" className={`text-sm px-1 ${msg.tipo === 'ok' ? 'text-success' : 'text-error'}`}>{msg.texto}</p>}

      <div className="grid sm:grid-cols-2 gap-2">
        <button disabled={salvando} onClick={() => salvar()}
          className="h-12 rounded-2xl bg-primary-fixed text-on-primary font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
          <Icon name="save" style={{ fontSize: 20 }} /> {salvando ? 'Salvando…' : 'Salvar configuração'}
        </button>
        <button disabled={testando || salvando} onClick={testar}
          className="h-12 rounded-2xl bg-surface-container text-on-surface font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
          <Icon name="network_check" style={{ fontSize: 20 }} /> {testando ? 'Testando…' : 'Testar conexão'}
        </button>
      </div>

      {teste && (
        <div role="status" className={`rounded-2xl p-4 text-sm ${teste.ok ? 'bg-success/10' : 'bg-error/10'}`}>
          {teste.ok ? (
            <p className="text-success font-semibold flex items-center gap-2"><Icon name="check_circle" style={{ fontSize: 20 }} /> Conexão ok com {teste.provider === 'gemini' ? 'Gemini' : 'Claude'} ({teste.modelo}).</p>
          ) : (
            <p className="text-error font-semibold flex items-center gap-2"><Icon name="error" style={{ fontSize: 20 }} /> Falhou{teste.provider ? ` (${teste.provider === 'gemini' ? 'Gemini' : 'Claude'})` : ''}: {teste.erro || 'erro desconhecido'}</p>
          )}
          {teste.painel === 'sem_service_key' && (
            <p className="text-on-surface-variant text-xs mt-2">
              O servidor ainda não consegue ler as chaves salvas aqui: defina <b>SUPABASE_SERVICE_ROLE_KEY</b> no ambiente do servidor (.env e Vercel).
              {teste.fonte === 'ambiente' && ' Por enquanto o teste usou a chave das variáveis de ambiente.'}
            </p>
          )}
          {teste.painel === 'erro_rpc' && (
            <p className="text-on-surface-variant text-xs mt-2">O servidor não conseguiu ler a configuração do banco. Confira se o admin_extras.sql foi rodado e se a SUPABASE_SERVICE_ROLE_KEY está correta.</p>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminIA;
