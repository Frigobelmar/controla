import { useState, useEffect, useCallback } from 'react';
import Icon from '../components/Icon';
import {
  getWhatsappAdminConfig, salvarWhatsappAdminConfig, testarWhatsapp, funcaoAusente, acessoNegado,
  conectarWhatsappQr, statusWhatsappQr, desconectarWhatsappQr, registrarWebhookWhatsapp, testarBotoesWhatsapp,
} from '../lib/admin';

const inputCls = 'w-full h-12 bg-surface-container border border-transparent rounded-2xl px-4 text-on-surface outline-none focus:border-primary-fixed transition-colors';

const Interruptor = ({ ligado, onChange, titulo, texto }) => (
  <div className="flex items-center gap-4">
    <div className="min-w-0 flex-1">
      <h3 className="font-headline font-bold">{titulo}</h3>
      <p className="text-xs text-on-surface-variant mt-1">{texto}</p>
    </div>
    <button type="button" role="switch" aria-checked={ligado} aria-label={titulo} onClick={() => onChange(!ligado)}
      className={`relative w-14 h-8 rounded-full shrink-0 transition-colors ${ligado ? 'bg-primary-fixed' : 'bg-surface-container-highest'}`}>
      <span className={`absolute top-1 left-1 w-6 h-6 rounded-full bg-white shadow transition-transform ${ligado ? 'translate-x-6' : ''}`} />
    </button>
  </div>
);

const AdminWhatsApp = () => {
  const [cfg, setCfg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(null); // 'setup' | 'negado' | 'falha'
  const [form, setForm] = useState({ urlEnvio: '', inboxId: '', token: '', ativo: true, notificar: true });
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [numeroTeste, setNumeroTeste] = useState('');
  const [msg, setMsg] = useState(null);     // { tipo: 'ok' | 'erro', texto }
  const [teste, setTeste] = useState(null); // { ok, detalhe, status }
  const [copiado, setCopiado] = useState(false);
  const [testandoBotoes, setTestandoBotoes] = useState(false);
  const [testeBotoes, setTesteBotoes] = useState(null); // { erro } | { resultados: [{ formato, ok, status, detalhe }] }
  const [conexao, setConexao] = useState(null);   // { estado, qrcode, paircode, numero, nome } da instância na UazAPI
  const [conexaoErro, setConexaoErro] = useState('');
  const [conectando, setConectando] = useState(false); // chamada em andamento
  const [numeroPareamento, setNumeroPareamento] = useState('');
  const [registrando, setRegistrando] = useState(false);
  const [webhookMsg, setWebhookMsg] = useState(null);

  const aplicarConexao = (r) => {
    if (r?.ok) { setConexao(r); setConexaoErro(''); }
    else setConexaoErro(r?.detalhe || 'Não foi possível falar com a UazAPI.');
  };

  const carregar = useCallback(async () => {
    try {
      const c = await getWhatsappAdminConfig();
      setCfg(c);
      if (c) setForm((f) => ({ ...f, urlEnvio: c.url_envio || '', inboxId: c.inbox_id || '', ativo: c.ativo, notificar: c.notificar_lancamentos }));
      setErro(null);
    } catch (err) {
      if (funcaoAusente(err)) setErro('setup');
      else if (acessoNegado(err)) setErro('negado');
      else { console.error('Erro ao carregar a configuração do WhatsApp:', err); setErro('falha'); }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const set = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }));

  // estado da conexão ao abrir a tela (só se já há token + URL salvos)
  const prontoParaConectar = !!cfg?.token_configurado && !!cfg?.url_envio;
  useEffect(() => {
    if (!prontoParaConectar) return;
    let cancelado = false;
    statusWhatsappQr().then((r) => { if (!cancelado) aplicarConexao(r); }).catch(() => { /* sem rede: o botão tenta de novo */ });
    return () => { cancelado = true; };
  }, [prontoParaConectar]);

  // enquanto espera a leitura do QR Code, confere a conexão a cada 3 s (e renova o QR se a UazAPI gerar outro)
  const aguardando = conexao?.estado === 'conectando';
  useEffect(() => {
    if (!aguardando) return;
    let cancelado = false;
    const id = setInterval(async () => {
      try { const r = await statusWhatsappQr(); if (!cancelado) aplicarConexao(r); } catch { /* tenta no próximo ciclo */ }
    }, 3000);
    return () => { cancelado = true; clearInterval(id); };
  }, [aguardando]);

  const gerarQr = async (comNumero = false) => {
    setConectando(true); setConexaoErro(''); setWebhookMsg(null);
    try { aplicarConexao(await conectarWhatsappQr(comNumero ? numeroPareamento : '')); }
    catch (err) { setConexaoErro(err.message); }
    finally { setConectando(false); }
  };

  const desconectar = async () => {
    if (!confirm('Desconectar o WhatsApp? O agente para de receber e enviar mensagens até conectar de novo.')) return;
    setConectando(true); setConexaoErro('');
    try { aplicarConexao(await desconectarWhatsappQr()); }
    catch (err) { setConexaoErro(err.message); }
    finally { setConectando(false); }
  };

  const registrarWebhook = async () => {
    setRegistrando(true); setWebhookMsg(null);
    try {
      const r = await registrarWebhookWhatsapp();
      setWebhookMsg(r.ok ? { tipo: 'ok', texto: 'Webhook de entrada registrado na UazAPI.' }
        : { tipo: 'erro', texto: `A UazAPI recusou${r.status ? ` (HTTP ${r.status})` : ''}: ${r.detalhe || 'erro desconhecido'}. Cadastre a URL manualmente.` });
    } catch (err) {
      setWebhookMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setRegistrando(false);
    }
  };

  const salvar = async (extra = {}) => {
    setSalvando(true); setMsg(null); setTeste(null);
    try {
      await salvarWhatsappAdminConfig({ ...form, ...extra });
      setForm((f) => ({ ...f, token: '' }));
      await carregar();
      setMsg({ tipo: 'ok', texto: extra.removerToken ? 'Token removido.' : extra.gerarSegredo ? 'Novo segredo gerado: atualize a URL de entrada na UazAPI.' : 'Configuração salva.' });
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
      setTeste(await testarWhatsapp(numeroTeste));
    } catch (err) {
      setTeste({ ok: false, detalhe: err.message });
    } finally {
      setTestando(false);
    }
  };

  const testarBotoes = async () => {
    setTestandoBotoes(true); setTesteBotoes(null);
    try { setTesteBotoes(await testarBotoesWhatsapp(numeroTeste)); }
    catch (err) { setTesteBotoes({ erro: err.message }); }
    finally { setTestandoBotoes(false); }
  };

  const urlEntrada = cfg ? `${window.location.origin}/api/whatsapp?s=${cfg.segredo}` : '';
  const copiar = async () => {
    try { await navigator.clipboard.writeText(urlEntrada); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* sem permissão */ }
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
          Rode o arquivo <code className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface">whatsapp_agente.sql</code> no SQL Editor do Supabase
          e recarregue esta página.
        </p>
      </div>
    );
  }
  if (erro) {
    return <p role="alert" className="text-sm text-error">{erro === 'negado' ? 'Esta área é só para administradores.' : 'Não foi possível carregar a configuração. Tente atualizar.'}</p>;
  }

  return (
    <div className="grid gap-4 max-w-3xl">
      <div className="app-card p-5">
        <div className="flex items-start gap-3">
          <Icon name="chat" className="text-primary-fixed" style={{ fontSize: 28 }} />
          <div>
            <h2 className="font-headline font-bold text-lg leading-tight">Agente do WhatsApp (UazAPI)</h2>
            <p className="text-sm text-on-surface-variant mt-1">
              O usuário conversa com o agente pelo WhatsApp (consulta, lança e altera os dados da conta dele), recebe um aviso a cada novo lançamento e
              pode responder com a categoria. O número dele é o que está conectado em Ajustes &gt; WhatsApp IA.
            </p>
          </div>
        </div>
      </div>

      <section className="app-card p-5" aria-label="Webhook de envio">
        <div className="flex items-center gap-3">
          <Icon name="send" className="text-primary-fixed" style={{ fontSize: 24 }} />
          <h3 className="font-headline font-bold flex-1">1. Webhook de envio (mensagens para os usuários)</h3>
        </div>
        <label className="block mt-3">
          <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">URL do servidor / webhook de envio</span>
          <input type="url" inputMode="url" spellCheck={false} value={form.urlEnvio} onChange={(e) => set('urlEnvio', e.target.value)}
            placeholder="https://seu-servidor.uazapi.com/send/text" className={inputCls} />
          <span className="block text-[11px] text-on-surface-variant/80 mt-1 ml-1">
            Endpoint da UazAPI que envia texto. Se colar só o endereço do servidor, o sistema completa com <b>/send/text</b>.
            Cada mensagem vai como POST JSON <code>{'{ "number": "5511999999999", "text": "..." }'}</code>.
          </span>
        </label>

        <label className="block mt-3">
          <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">ID da caixa de entrada (inbox) — formato novo</span>
          <input type="text" spellCheck={false} value={form.inboxId} onChange={(e) => set('inboxId', e.target.value)}
            placeholder="ex.: r0269625d29bfbd (deixe vazio no formato antigo)" className={inputCls} />
          <span className="block text-[11px] text-on-surface-variant/80 mt-1 ml-1">
            Na API nova (<b>orkesio.com/docs</b>) o endereço é o do seu subdomínio (ex.: <code>https://equipe.orkesio.dev</code>) e toda chamada leva o cabeçalho <code>inboxid</code>.
            Com este campo preenchido o envio vai por <code>POST /messages</code>; vazio, usa o formato antigo (<code>/send/text</code>).
          </span>
        </label>

        <p className="mt-3 text-xs flex items-center gap-1.5">
          {cfg?.token_configurado ? (
            <><Icon name="key" className="text-success" style={{ fontSize: 16 }} /><span className="text-success font-semibold">Token cadastrado</span><span className="text-on-surface-variant">· termina em ••••{cfg.token_final}</span></>
          ) : (
            <><Icon name="key_off" className="text-on-surface-variant" style={{ fontSize: 16 }} /><span className="text-on-surface-variant">Nenhum token cadastrado</span></>
          )}
        </p>
        <label className="block mt-2">
          <span className="block text-xs font-medium text-on-surface-variant mb-1.5 ml-1">{cfg?.token_configurado ? 'Trocar o token (deixe em branco para manter)' : 'Token da instância'}</span>
          <input type="password" name="token-whatsapp" autoComplete="new-password" spellCheck={false}
            value={form.token} onChange={(e) => set('token', e.target.value)} placeholder="Cole o token da instância aqui" className={inputCls} />
          <span className="block text-[11px] text-on-surface-variant/80 mt-1 ml-1">
            Enviado no cabeçalho <code>token</code>. Fica guardado no banco, fora do alcance do navegador: depois de salvo, só os 4 últimos caracteres aparecem.
          </span>
        </label>
        {cfg?.token_configurado && (
          <button type="button" disabled={salvando}
            onClick={() => { if (confirm('Remover o token? O agente deixa de enviar mensagens pelo WhatsApp.')) salvar({ removerToken: true }); }}
            className="mt-3 text-xs font-semibold text-error flex items-center gap-1.5 disabled:opacity-60">
            <Icon name="delete" style={{ fontSize: 16 }} /> {salvando ? 'Removendo…' : 'Remover token'}
          </button>
        )}
        {msg && <p role="status" className={`text-xs mt-2 ${msg.tipo === 'ok' ? 'text-success' : 'text-error'}`}>{msg.texto}</p>}
      </section>

      <section className="app-card p-5" aria-label="Conexão do WhatsApp por QR Code">
        <div className="flex items-center gap-3">
          <Icon name="qr_code_2" className="text-primary-fixed" style={{ fontSize: 24 }} />
          <h3 className="font-headline font-bold flex-1">2. Conectar o WhatsApp (QR Code)</h3>
          {conexao && (
            <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${conexao.estado === 'conectado' ? 'bg-success/15 text-success' : conexao.estado === 'conectando' ? 'bg-primary-fixed/15 text-primary-fixed' : 'bg-surface-container text-on-surface-variant'}`}>
              {conexao.estado === 'conectado' ? 'Conectado' : conexao.estado === 'conectando' ? 'Aguardando leitura' : 'Desconectado'}
            </span>
          )}
        </div>

        {!prontoParaConectar ? (
          <p className="text-xs text-on-surface-variant mt-3">Salve a URL e o token da instância (passo 1) para liberar a conexão.</p>
        ) : (
          <>
            {conexao?.estado === 'conectado' ? (
              <div className="mt-3 rounded-2xl bg-success/10 p-4 flex items-center gap-3">
                <Icon name="check_circle" className="text-success" style={{ fontSize: 28 }} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold text-success">WhatsApp conectado</p>
                  <p className="text-xs text-on-surface-variant truncate">
                    {[conexao.nome, conexao.numero && `final ${conexao.numero.slice(-4)}`].filter(Boolean).join(' · ') || 'A instância está online.'}
                  </p>
                </div>
                <button type="button" disabled={conectando} onClick={desconectar}
                  className="h-10 px-4 rounded-full bg-surface-container text-error text-xs font-semibold shrink-0 active:scale-95 transition disabled:opacity-60">
                  Desconectar
                </button>
              </div>
            ) : (
              <div className="mt-3">
                <p className="text-xs text-on-surface-variant">
                  Clique em <b>Gerar QR Code</b> e, no celular que será o número do agente, abra o WhatsApp &gt; <b>Aparelhos conectados</b> &gt; <b>Conectar um aparelho</b> e escaneie.
                </p>
                {conexao?.qrcode && (
                  <div className="mt-3 flex flex-col items-center gap-2">
                    <img src={conexao.qrcode} alt="QR Code para conectar o WhatsApp" className="w-56 h-56 rounded-2xl bg-white p-2" />
                    <p className="text-[11px] text-on-surface-variant flex items-center gap-1.5">
                      <span className="w-3 h-3 border-2 border-primary-fixed/30 border-t-primary-fixed rounded-full animate-spin" /> Aguardando a leitura… o QR renova sozinho.
                    </p>
                  </div>
                )}
                {conexao?.paircode && (
                  <p className="mt-3 text-center text-sm">Código de pareamento: <b className="font-mono tracking-widest text-lg">{conexao.paircode}</b></p>
                )}
                <button type="button" disabled={conectando} onClick={() => gerarQr(false)}
                  className="mt-3 h-11 px-5 rounded-2xl bg-primary-fixed text-on-primary text-sm font-semibold flex items-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
                  <Icon name="qr_code_scanner" style={{ fontSize: 20 }} /> {conectando ? 'Gerando…' : conexao?.qrcode ? 'Gerar novo QR Code' : 'Gerar QR Code'}
                </button>
                <details className="mt-3">
                  <summary className="text-xs font-semibold text-on-surface-variant cursor-pointer">Sem câmera? Conectar por código de pareamento</summary>
                  <div className="mt-2 flex gap-2">
                    <input type="tel" inputMode="tel" value={numeroPareamento} onChange={(e) => setNumeroPareamento(e.target.value)}
                      placeholder="Número do WhatsApp com DDD" aria-label="Número para o código de pareamento" className={inputCls} />
                    <button type="button" disabled={conectando || !numeroPareamento.trim()} onClick={() => gerarQr(true)}
                      className="h-12 px-4 rounded-2xl bg-surface-container text-on-surface font-semibold text-sm shrink-0 active:scale-95 transition disabled:opacity-60">
                      Gerar código
                    </button>
                  </div>
                </details>
              </div>
            )}
            {conexaoErro && <p role="alert" className="text-xs text-error mt-3">{conexaoErro}</p>}
          </>
        )}
      </section>

      <section className="app-card p-5" aria-label="Webhook de entrada">
        <div className="flex items-center gap-3">
          <Icon name="inbox" className="text-primary-fixed" style={{ fontSize: 24 }} />
          <h3 className="font-headline font-bold flex-1">3. Webhook de entrada (mensagens dos usuários)</h3>
        </div>
        <p className="text-xs text-on-surface-variant mt-2">
          No provedor, configure o webhook com esta URL, evento <b>message.received</b> (formato antigo: <b>messages</b>) e ignore as mensagens enviadas pela API (<b>sent_by_api</b>). Ou use o botão abaixo para registrar automaticamente:
        </p>
        <div className="mt-3 flex gap-2">
          <input readOnly value={urlEntrada} onFocus={(e) => e.target.select()} aria-label="URL do webhook de entrada" className={`${inputCls} text-xs font-mono`} />
          <button type="button" onClick={copiar} aria-label="Copiar URL"
            className="h-12 px-4 rounded-2xl bg-surface-container text-on-surface font-semibold text-sm flex items-center gap-1.5 shrink-0 active:scale-95 transition">
            <Icon name={copiado ? 'check' : 'content_copy'} style={{ fontSize: 18 }} /> {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>
        <p className="text-[11px] text-on-surface-variant/80 mt-2">
          O trecho <code>?s=…</code> é o segredo que impede estranhos de falar com o agente. Só números conectados em Ajustes são atendidos.
        </p>
        <button type="button" disabled={registrando || !prontoParaConectar} onClick={registrarWebhook}
          className="mt-3 h-11 px-5 rounded-2xl bg-surface-container text-on-surface text-sm font-semibold flex items-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
          <Icon name="webhook" style={{ fontSize: 20 }} /> {registrando ? 'Registrando…' : 'Registrar este webhook na UazAPI automaticamente'}
        </button>
        {webhookMsg && <p role="status" className={`text-xs mt-2 ${webhookMsg.tipo === 'ok' ? 'text-success' : 'text-error'}`}>{webhookMsg.texto}</p>}
        <button type="button" disabled={salvando}
          onClick={() => { if (confirm('Gerar um novo segredo? A URL antiga deixa de funcionar até você atualizá-la na UazAPI.')) salvar({ gerarSegredo: true }); }}
          className="mt-3 text-xs font-semibold text-on-surface-variant flex items-center gap-1.5 disabled:opacity-60">
          <Icon name="autorenew" style={{ fontSize: 16 }} /> Gerar novo segredo
        </button>
      </section>

      <section className="app-card p-5 grid gap-5">
        <Interruptor ligado={form.ativo} onChange={(v) => set('ativo', v)} titulo="Agente do WhatsApp ativo"
          texto={form.ativo ? 'O agente responde as mensagens recebidas e envia avisos.' : 'Desligado: nenhuma mensagem é respondida nem enviada.'} />
        <Interruptor ligado={form.notificar} onChange={(v) => set('notificar', v)} titulo="Avisar cada novo lançamento"
          texto={form.notificar ? 'Ao salvar um lançamento no app, o usuário recebe um aviso e pode responder com a categoria. Cada usuário também pode desligar em Ajustes.' : 'Nenhum aviso de lançamento é enviado.'} />
      </section>

      {msg && <p role="status" className={`text-sm px-1 ${msg.tipo === 'ok' ? 'text-success' : 'text-error'}`}>{msg.texto}</p>}

      <button disabled={salvando} onClick={() => salvar()}
        className="h-12 rounded-2xl bg-primary-fixed text-on-primary font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
        <Icon name="save" style={{ fontSize: 20 }} /> {salvando ? 'Salvando…' : 'Salvar configuração'}
      </button>

      <section className="app-card p-5" aria-label="Teste de envio">
        <h3 className="font-headline font-bold">Testar o envio</h3>
        <p className="text-xs text-on-surface-variant mt-1">Salve antes. Manda uma mensagem de teste pelo webhook de envio. Em branco, usa o WhatsApp conectado na sua conta.</p>
        <div className="mt-3 flex gap-2">
          <input type="tel" inputMode="tel" value={numeroTeste} onChange={(e) => setNumeroTeste(e.target.value)} placeholder="(11) 99999-9999" aria-label="Número para o teste" className={inputCls} />
          <button disabled={testando || salvando} onClick={testar}
            className="h-12 px-5 rounded-2xl bg-surface-container text-on-surface font-semibold flex items-center gap-2 shrink-0 active:scale-[0.98] transition disabled:opacity-60">
            <Icon name="network_check" style={{ fontSize: 20 }} /> {testando ? 'Enviando…' : 'Enviar teste'}
          </button>
        </div>
        {teste && (
          <div role="status" className={`rounded-2xl p-4 text-sm mt-3 ${teste.ok ? 'bg-success/10' : 'bg-error/10'}`}>
            {teste.ok
              ? <p className="text-success font-semibold flex items-center gap-2"><Icon name="check_circle" style={{ fontSize: 20 }} /> Mensagem enviada para o número final {teste.numero_final}. Confira no WhatsApp.</p>
              : <p className="text-error font-semibold flex items-start gap-2"><Icon name="error" style={{ fontSize: 20 }} /><span>Falhou{teste.status ? ` (HTTP ${teste.status})` : ''}: {teste.detalhe || 'erro desconhecido'}</span></p>}
          </div>
        )}

        <div className="mt-5 pt-4 border-t border-surface-container-highest">
          <h4 className="font-semibold text-sm">Testar botões e menu</h4>
          <p className="text-xs text-on-surface-variant mt-1">
            Envia 3 mensagens (botões, botões no formato antigo e menu em lista) para o número acima e mostra a resposta do servidor de cada uma.
            Confira no celular quais aparecem com os botões.
          </p>
          <button disabled={testandoBotoes || salvando} onClick={testarBotoes}
            className="mt-3 h-11 px-5 rounded-2xl bg-surface-container text-on-surface text-sm font-semibold flex items-center gap-2 active:scale-[0.98] transition disabled:opacity-60">
            <Icon name="smart_button" style={{ fontSize: 20 }} /> {testandoBotoes ? 'Enviando…' : 'Enviar teste de botões'}
          </button>
          {testeBotoes?.erro && <p role="alert" className="text-xs text-error mt-3">{testeBotoes.erro}</p>}
          {testeBotoes?.resultados && (
            <ul className="mt-3 grid gap-2" role="status">
              {testeBotoes.resultados.map((r) => (
                <li key={r.formato} className={`rounded-2xl p-3 text-xs ${r.ok ? 'bg-success/10 text-success' : 'bg-error/10 text-error'}`}>
                  <b>{r.formato}</b>: {r.ok ? 'o servidor aceitou o envio' : `recusado${r.status ? ` (HTTP ${r.status})` : ''} — ${r.detalhe || 'erro desconhecido'}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};

export default AdminWhatsApp;
