import { supabase } from './supabase';

/* ────────────────────────────────────────────────────────────────────────────
   Administração (funções criadas por admin_schema.sql). Toda a checagem de quem
   é administrador acontece NO BANCO; o app só pergunta e mostra.
   ──────────────────────────────────────────────────────────────────────────── */

/** true quando admin_schema.sql ainda não foi aplicado (função inexistente) */
export const funcaoAusente = (err) =>
  !!err && (err.code === 'PGRST202' || err.code === '42883' || /could not find the function|does not exist/i.test(err.message || ''));

export const acessoNegado = (err) => !!err && (err.code === '42501' || /acesso negado/i.test(err.message || ''));

/** 'ADMIN' | 'NAO_ADMIN' | 'SETUP' (admin_schema.sql ainda não foi rodado no Supabase) */
export async function statusAdmin() {
  const { data, error } = await supabase.rpc('is_admin');
  if (error) return funcaoAusente(error) ? 'SETUP' : 'NAO_ADMIN';
  return data === true ? 'ADMIN' : 'NAO_ADMIN';
}

/** Registra que o usuário abriu o app; devolve o status de liberação ('LIBERADO', 'BLOQUEADO'...) */
export async function registrarAcesso() {
  const { data, error } = await supabase.rpc('registrar_acesso');
  if (error) return null;
  return data ?? null;
}

export async function getUsuariosAdmin() {
  const { data, error } = await supabase.rpc('admin_usuarios');
  if (error) throw error;
  return data ?? [];
}

export async function definirStatusUsuario(userId, status) {
  const { data, error } = await supabase.rpc('admin_definir_status', { p_user_id: userId, p_status: status });
  if (error) throw error;
  return data;
}

/** Exclui o usuário e todos os dados dele (irreversível). Devolve o e-mail excluído. */
export async function excluirUsuario(userId) {
  const { data, error } = await supabase.rpc('admin_excluir_usuario', { p_user_id: userId });
  if (error) throw error;
  return data;
}

/* ───────────────────────── Agente IA (chave e liberação) ───────────────────────── */
/** Configuração atual, SEM a chave inteira: só se existe e os 4 últimos caracteres. */
export async function getIAConfig() {
  const { data, error } = await supabase.rpc('admin_ia_config');
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) ?? null;
}

/** chaveAnthropic/chaveGemini vazias = mantém a que já existe; remover = 'anthropic' | 'gemini' apaga a chave. */
export async function salvarIAConfig({ provider, chaveAnthropic, chaveGemini, modeloAnthropic, modeloGemini, liberadoTodos, remover }) {
  const { error } = await supabase.rpc('admin_ia_salvar', {
    p_provider: provider,
    p_chave_anthropic: chaveAnthropic || null,
    p_chave_gemini: chaveGemini || null,
    p_modelo_anthropic: modeloAnthropic || null,
    p_modelo_gemini: modeloGemini || null,
    p_liberado_todos: liberadoTodos,
    p_remover: remover || null,
  });
  if (error) throw error;
}

/** Faz uma chamada real ao provedor escolhido (pelo servidor) para validar chave e modelo. */
export async function testarIA() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const resp = await fetch('/api/agente', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ teste: true }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || json.mensagem || 'Não foi possível testar agora.');
  return json; // { ok, provider, modelo, fonte: 'painel'|'ambiente', painel: 'ok'|'sem_service_key'|'erro_rpc', erro? }
}

/* ───────────────────────── Agente do WhatsApp (UazAPI) ───────────────────────── */
/** Configuração atual, SEM o token inteiro: só se existe e os 4 últimos caracteres. */
export async function getWhatsappAdminConfig() {
  const { data, error } = await supabase.rpc('admin_whatsapp_config');
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) ?? null;
}

/** token vazio = mantém o atual; removerToken apaga; gerarSegredo troca o segredo do webhook de entrada. */
export async function salvarWhatsappAdminConfig({ urlEnvio, inboxId, token, ativo, notificar, gerarSegredo, removerToken }) {
  const args = {
    p_url: urlEnvio || '',
    p_token: token || null,
    p_ativo: ativo,
    p_notificar: notificar,
    p_gerar_segredo: !!gerarSegredo,
    p_remover_token: !!removerToken,
  };
  let { error } = await supabase.rpc('admin_whatsapp_salvar', { ...args, p_inbox_id: inboxId || '' });
  if (error && funcaoAusente(error)) {
    // banco ainda na versão antiga do whatsapp_agente.sql (sem inbox_id): sem inbox, salva como antes
    if (inboxId) throw new Error('Rode de novo o arquivo whatsapp_agente.sql no SQL Editor do Supabase para salvar o ID da caixa de entrada.');
    ({ error } = await supabase.rpc('admin_whatsapp_salvar', args));
  }
  if (error) throw error;
}

/** Envia uma mensagem de teste (pelo servidor) usando a configuração já salva. */
async function acaoAdminWhatsapp(corpo, erroPadrao) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const resp = await fetch('/api/whatsapp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || erroPadrao);
  return json;
}

export const testarWhatsapp = (numero) => acaoAdminWhatsapp({ acao: 'teste', numero }, 'Não foi possível testar agora.'); // { ok, status, detalhe, numero_final }

/** Envia 3 mensagens de teste (botões, botões no formato antigo e menu em lista) e devolve { ok, resultados: [{ formato, ok, status, detalhe }] }. */
export const testarBotoesWhatsapp = (numero) => acaoAdminWhatsapp({ acao: 'teste_botoes', numero }, 'Não foi possível testar os botões agora.');

/** Conexão do número por QR Code. Devolvem { ok, estado: 'conectado'|'conectando'|'desconectado', qrcode, paircode, numero, nome } ou { ok:false, detalhe }. */
export const conectarWhatsappQr = (numero) => acaoAdminWhatsapp({ acao: 'qr_conectar', numero }, 'Não foi possível gerar o QR Code agora.');
export const statusWhatsappQr = () => acaoAdminWhatsapp({ acao: 'qr_status' }, 'Não foi possível consultar a conexão agora.');
export const desconectarWhatsappQr = () => acaoAdminWhatsapp({ acao: 'qr_desconectar' }, 'Não foi possível desconectar agora.');
/** Cadastra na UazAPI o webhook de entrada (URL com o segredo, evento messages, ignorando as enviadas pela API). */
export const registrarWebhookWhatsapp = () => acaoAdminWhatsapp({ acao: 'registrar_webhook' }, 'Não foi possível registrar o webhook agora.');

/* ───────────────────────── classificação ───────────────────────── */
const DIA = 24 * 60 * 60 * 1000;

/** Última vez que o usuário apareceu: o mais recente entre acesso ao app, login e último lançamento. */
export function ultimaAtividade(u) {
  const datas = [u.ultimo_acesso, u.ultimo_login, u.ultimo_lancamento].filter(Boolean).map((d) => new Date(d).getTime());
  return datas.length ? Math.max(...datas) : null;
}

export function diasDesde(ts, agora = Date.now()) {
  return ts == null ? null : Math.max(0, Math.floor((agora - ts) / DIA));
}

/** RODANDO (até 7 dias) | PARADO (8–30) | INATIVO (mais de 30) | NUNCA (sem nenhuma atividade) */
export function situacaoUso(u, agora = Date.now()) {
  const dias = diasDesde(ultimaAtividade(u), agora);
  if (dias == null) return 'NUNCA';
  if (dias <= 7) return 'RODANDO';
  if (dias <= 30) return 'PARADO';
  return 'INATIVO';
}

/** EM_DIA (acesso liberado) | PENDENTE | BLOQUEADO | SEM_REGISTRO */
export function situacaoAcesso(u) {
  switch ((u.status || '').toUpperCase()) {
    case 'LIBERADO': return 'EM_DIA';
    case 'PENDENTE': return 'PENDENTE';
    case 'BLOQUEADO': return 'BLOQUEADO';
    default: return 'SEM_REGISTRO';
  }
}

export function resumoAdmin(usuarios, agora = Date.now()) {
  const r = { total: usuarios.length, emDia: 0, pendentes: 0, bloqueados: 0, semRegistro: 0, rodando: 0, parados: 0, inativos: 0, nunca: 0, novos30d: 0, emDiaRodando: 0 };
  for (const u of usuarios) {
    const a = situacaoAcesso(u), s = situacaoUso(u, agora);
    if (a === 'EM_DIA') r.emDia++;
    else if (a === 'PENDENTE') r.pendentes++;
    else if (a === 'BLOQUEADO') r.bloqueados++;
    else r.semRegistro++;
    if (s === 'RODANDO') r.rodando++;
    else if (s === 'PARADO') r.parados++;
    else if (s === 'INATIVO') r.inativos++;
    else r.nunca++;
    if (a === 'EM_DIA' && s === 'RODANDO') r.emDiaRodando++;
    if (u.cadastro && agora - new Date(u.cadastro).getTime() <= 30 * DIA) r.novos30d++;
  }
  return r;
}
