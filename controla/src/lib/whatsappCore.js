/* global Buffer */
// Funções do servidor para o WhatsApp via UazAPI (usadas só por api/whatsapp.js — nunca importe isto no navegador).
//
// Dois formatos de API (o provedor migrou a documentação para orkesio.com/docs):
//   - NOVO (Orkesio): quando há "ID da caixa de entrada" (inbox_id) na configuração. Cabeçalhos "token" + "inboxid";
//     envio POST /messages { to, type:'text', text }; entrada = evento "message.received".
//   - ANTIGO (UazAPI): sem inbox_id. Cabeçalho "token"; envio POST /send/text { number, text }; entrada = evento "messages".
// Tudo que depende do formato está em: cabecalhos(), urlDeEnvio(), enviarTexto(), rotasUazapi(), extrairMensagem().
import crypto from 'node:crypto';

export const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');

/** Compara segredos sem vazar tempo de resposta. */
export function segredoConfere(recebido, esperado) {
  const a = Buffer.from(String(recebido ?? ''));
  const b = Buffer.from(String(esperado ?? ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** O WhatsApp brasileiro às vezes omite o 9º dígito: devolve o número nas duas formas (com 55). */
export function variantesTelefone(valor) {
  let d = soDigitos(valor);
  if (!d) return [];
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  const set = new Set([d]);
  if (d.startsWith('55')) {
    const ddd = d.slice(2, 4), resto = d.slice(4);
    if (resto.length === 9 && resto[0] === '9') set.add(`55${ddd}${resto.slice(1)}`);
    if (resto.length === 8) set.add(`55${ddd}9${resto}`);
  }
  return [...set];
}

/** Endpoint de envio: aceita a URL completa ou só o endereço do servidor (aí completa com /messages ou /send/text). */
export function urlDeEnvio(url, inboxId) {
  const u = String(url ?? '').trim();
  if (!u) return '';
  try {
    const p = new URL(u);
    return p.pathname === '/' || p.pathname === '' ? `${p.origin}${inboxId ? '/messages' : '/send/text'}${p.search}` : u;
  } catch { return ''; }
}

/** Cabeçalhos de toda chamada à API: token (+ inboxid no formato novo). */
const cabecalhos = (cfg) => ({
  'content-type': 'application/json', accept: 'application/json', token: cfg.token,
  ...(cfg.inbox_id ? { inboxid: String(cfg.inbox_id) } : {}),
});

/** Caminhos de conexão e do webhook, conforme o formato. */
export const rotasUazapi = (cfg) => (cfg?.inbox_id
  ? { conectar: '/inbox/connect', status: '/inbox/status', desconectar: '/inbox/disconnect', webhook: '/webhooks' }
  : { conectar: '/instance/connect', status: '/instance/status', desconectar: '/instance/disconnect', webhook: '/webhook' });

/** Corpo do cadastro do webhook de entrada (só mensagens recebidas; ignora o eco das enviadas pela API). */
export const corpoWebhook = (cfg, url) => (cfg?.inbox_id
  ? { name: 'Controla+', url, enabled: true, events: ['message.received'], exclude: ['sent_by_api'] }
  : { enabled: true, url, events: ['messages'], excludeMessages: ['wasSentByApi'] });

/**
 * Botões de resposta rápida enviados junto da resposta do agente (formato novo). Ao tocar, o texto volta como mensagem
 * do usuário (o id vira um pedido claro em ATALHOS_BOTOES, api/whatsapp.js). O WhatsApp aceita no máximo 3 por mensagem
 * e títulos de até 20 caracteres.
 */
export const BOTOES = {
  novo: { id: 'novo_lancamento', title: '➕ Novo lançamento' },
  resumo: { id: 'ver_resumo', title: '📊 Ver resumo' },
  editar: { id: 'editar_lancamento', title: '✏️ Alterar' },
  excluir: { id: 'excluir_lancamento', title: '🗑️ Excluir' },
  categoria: { id: 'escolher_categoria', title: '🏷️ Categoria' },
  criar: { id: 'criar_categoria', title: '➕ Criar categoria' },
  sim: { id: 'confirmar_sim', title: '✅ Sim' },
  nao: { id: 'confirmar_nao', title: '❌ Não' },
};

const ultimaOcorrencia = (texto, re) => [...texto.matchAll(re)].pop();

/**
 * O agente escolhe o menu com linhas invisíveis ao usuário, em qualquer ponto da resposta:
 *   [[botoes: editar, categoria, excluir]]   → até 3 botões
 *   [[categorias: Alimentação; Transporte]]  → menu em lista com as categorias (+ "Nova categoria")
 * E o modelo às vezes copia a linha "[ref: ...]" do histórico: também é removida.
 * Devolve { texto, botoes?, lista? }. Sem linha: após um lançamento, alterar/categoria/excluir; resposta que termina em
 * pergunta ou erro: sem botões; demais: novo lançamento / ver resumo.
 */
export function escolherBotoes(resposta, { falhou = false, registrou = false } = {}) {
  const bruto = String(resposta ?? '');
  const mb = ultimaOcorrencia(bruto, /\[\[\s*botoes\s*:([^\]]*)\]\]/gi);
  const mc = ultimaOcorrencia(bruto, /\[\[\s*categorias\s*:([^\]]*)\]\]/gi);
  const texto = bruto.replace(/\s*\[\[[^\]]*\]\]/g, '').replace(/\s*\[ref:[^\]]*\]/gi, '').trim();
  if (falhou) return { texto };
  if (mc) {
    const nomes = [...new Set(mc[1].split(/[;\n]+/).map((n) => n.replace(/[|[\]]/g, ' ').trim()).filter(Boolean))].slice(0, 9);
    if (nomes.length) {
      return { texto, lista: { botao: '🏷️ Categorias', itens: [...nomes.map((n, i) => ({ id: `cat_${i}`, title: n.slice(0, 24) })), { id: BOTOES.criar.id, title: '➕ Nova categoria' }] } };
    }
  }
  if (mb) {
    const ks = [...new Set(mb[1].split(/[\s,;]+/).map((k) => k.trim().toLowerCase()).filter((k) => BOTOES[k]))].slice(0, 3);
    return { texto, botoes: ks.length ? ks.map((k) => BOTOES[k]) : undefined };
  }
  if (registrou) return { texto, botoes: [BOTOES.editar, BOTOES.categoria, BOTOES.excluir] };
  if (/[?？]\s*$/.test(texto)) return { texto };
  return { texto, botoes: [BOTOES.novo, BOTOES.resumo] };
}
export const RODAPE_BOTOES = 'CONTROLE+ · Finanças Familiares 💰';
const LIMITE_TEXTO_BOTOES = 1000; // o WhatsApp corta o corpo de mensagens com botões em ~1024 caracteres

/**
 * Envia um texto. Com `botoes` ou `lista` (só no formato novo) tenta a mensagem interativa — em modo síncrono, para o erro
 * voltar na hora —, depois os botões no formato antigo (legacy) e por fim texto simples (com as opções escritas, no caso da
 * lista): a resposta nunca se perde. Devolve { ok, status, detalhe, formato } — nunca lança.
 */
export async function enviarTexto(cfg, numero, texto, { botoes, rodape, lista } = {}) {
  const url = urlDeEnvio(cfg?.url_envio, cfg?.inbox_id);
  if (!url || !cfg?.token) return { ok: false, status: 0, detalhe: 'Webhook de envio ou token não configurados.' };
  const dest = soDigitos(numero), msg = String(texto).slice(0, 3800);
  const interativo = lista?.itens?.length || botoes?.length;
  if (cfg.inbox_id && interativo && msg.length <= LIMITE_TEXTO_BOTOES) {
    const base = { to: dest, text: msg, ...(rodape ? { footer: rodape } : {}), options: { async: false } };
    const tentativas = lista?.itens?.length
      ? [['lista', { ...base, type: 'list', button_text: lista.botao, choices: lista.itens }]]
      : [['botoes', { ...base, type: 'buttons', choices: botoes }], ['botoes_legacy', { ...base, type: 'buttons', legacy: true, choices: botoes }]];
    for (const [formato, corpo] of tentativas) {
      const r = await postarMensagem(cfg, url, corpo);
      if (r.ok) return { ...r, formato };
      console.error(`[whatsapp] ${formato} recusado:`, r.status, String(r.detalhe).slice(0, 160));
    }
  }
  const plano = lista?.itens?.length ? `${msg}\n\n${lista.itens.map((i) => `• ${i.title}`).join('\n')}`.slice(0, 3800) : msg;
  const r = await postarMensagem(cfg, url, cfg.inbox_id ? { to: dest, type: 'text', text: plano } : { number: dest, text: plano });
  return { ...r, formato: 'texto' };
}

/** Diagnóstico do painel: envia os 3 formatos interativos, um por um (síncrono), e devolve o resultado de cada um. */
export async function testarInterativos(cfg, numero) {
  const url = urlDeEnvio(cfg?.url_envio, cfg?.inbox_id);
  if (!cfg?.inbox_id) return [{ formato: 'todos', ok: false, status: 0, detalhe: 'Preencha o ID da caixa de entrada (formato novo): os botões só existem nele.' }];
  const dest = soDigitos(numero);
  const base = { to: dest, footer: RODAPE_BOTOES, options: { async: false } };
  const opcoes = [BOTOES.editar, BOTOES.categoria, BOTOES.excluir];
  const casos = [
    ['Botões', { ...base, type: 'buttons', text: '🧪 Teste 1 de 3 — botões\nVocê vê os botões abaixo?', choices: opcoes }],
    ['Botões (formato antigo)', { ...base, type: 'buttons', legacy: true, text: '🧪 Teste 2 de 3 — botões (formato antigo)\nVocê vê os botões abaixo?', choices: opcoes }],
    ['Menu em lista', { ...base, type: 'list', text: '🧪 Teste 3 de 3 — menu em lista\nToque no botão para abrir o menu.', button_text: '🏷️ Categorias',
      choices: [{ id: 'cat_0', title: 'Alimentação' }, { id: 'cat_1', title: 'Transporte' }, { id: 'criar_categoria', title: '➕ Nova categoria' }] }],
  ];
  const out = [];
  for (const [formato, corpo] of casos) {
    const r = await postarMensagem(cfg, url, corpo);
    out.push({ formato, ok: r.ok, status: r.status, detalhe: r.detalhe });
  }
  return out;
}

async function postarMensagem(cfg, url, corpo) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: cabecalhos(cfg),
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(15000),
    });
    const bruto = await r.text().catch(() => '');
    if (!r.ok) console.error('[whatsapp] envio falhou', r.status, bruto.slice(0, 200));
    return { ok: r.ok, status: r.status, detalhe: r.ok ? '' : bruto.slice(0, 300) };
  } catch (e) {
    console.error('[whatsapp] envio erro', e.name, e.message);
    return { ok: false, status: 0, detalhe: e.name === 'TimeoutError' ? 'O servidor de envio demorou demais.' : e.message };
  }
}

const primeiraString = (...vs) => vs.find((v) => typeof v === 'string' && v.trim()) ?? '';

/**
 * Lê o corpo do webhook da UazAPI (evento "messages"), de forma tolerante a variações.
 * Devolve { ignorar: 'motivo' } ou { telefones: [..], texto, msgId, tipo, semTexto }.
 */
export function extrairMensagem(body) {
  const evento = String(body?.EventType ?? body?.event ?? body?.type ?? '');
  if (evento && !/message/i.test(evento)) return { ignorar: `evento ${evento}` };
  // formato novo: message.status / message.sent / message.failed... não são mensagens do usuário
  if (/^message\./i.test(evento) && !/^message\.received$/i.test(evento)) return { ignorar: `evento ${evento}` };

  const m = body?.message ?? body?.data?.message ?? body?.data ?? body ?? {};
  const chatid = primeiraString(m.chatid, m.chatId, m.chat_id, m.chat?.id, body?.chat?.wa_chatid, body?.chat?.id, body?.data?.chat?.id);

  if (m.fromMe === true || m.key?.fromMe === true || m.direction === 'out') return { ignorar: 'mensagem própria' };
  if (m.wasSentByApi === true) return { ignorar: 'enviada pela API' };
  if (m.isGroup === true || body?.data?.chat?.type === 'group' || /@g\.us$/.test(chatid)) return { ignorar: 'grupo' };

  const candidatos = [m.sender_pn, m.senderPn, m.author?.phone, m.author?.id, chatid, m.sender, m.from, body?.chat?.phone, body?.data?.chat?.phone, body?.data?.lead?.phone]
    .filter((v) => typeof v === 'string' && v && !/@lid$/.test(v));
  const telefones = [...new Set(candidatos.map((v) => soDigitos(String(v).split('@')[0])).filter((d) => d.length >= 10 && d.length <= 15))];

  const texto = primeiraString(
    m.text, typeof m.content === 'string' ? m.content : m.content?.text, m.body, m.conversation,
    m.message?.conversation, m.extendedTextMessage?.text, m.message?.extendedTextMessage?.text,
  ).trim();

  const tipo = String(m.messageType ?? m.type ?? '');
  const mime = String(primeiraString(m.mimetype, m.mimeType, m.mime_type, m.content?.mimetype, m.content?.mimeType)).toLowerCase();
  const t = `${tipo} ${mime}`.toLowerCase();
  let midia = null; // { rotulo, suportada }
  if (/image|sticker/.test(t)) midia = { rotulo: 'imagem', suportada: !/sticker/.test(t) };
  else if (/document|pdf/.test(t)) midia = { rotulo: 'documento', suportada: !mime || mime.includes('pdf') };
  else if (/audio|ptt|voice/.test(t)) midia = { rotulo: 'áudio', suportada: true, audio: true }; // vira texto por transcrição
  else if (/video/.test(t)) midia = { rotulo: 'vídeo', suportada: false };
  const idsMidia = [...new Set([m.messageid, m.id, m.messageId, m.key?.id].filter((v) => typeof v === 'string' && v))];
  const msgId = primeiraString(m.messageid, m.messageId, m.id, m.key?.id)
    || `${chatid}:${m.messageTimestamp ?? m.timestamp ?? ''}:${texto.slice(0, 40)}`;

  // toque em botão/lista (formato novo): type "interactive_reply" com option_id = id do botão
  const opcaoId = typeof m.option_id === 'string' ? m.option_id : '';
  return { telefones, texto, msgId: String(msgId).slice(0, 200), tipo, semTexto: !texto, midia, idsMidia, opcaoId };
}

/* ───────────────────────── avisos de lançamento ───────────────────────── */
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

/**
 * Monta o aviso de novos lançamentos. `texto` é o que o usuário recebe; `memoria` é o que fica no histórico
 * da conversa (texto + linha [ref: ...] com os ids, para o agente saber a quem aplicar a categoria depois).
 */
export function montarAvisoLancamentos(linhas, sugestoes = [], tabela = 'transacoes_financeiras') {
  const cartao = tabela === 'cartao_compras';
  const despesa = linhas[0]?.tipo !== 'RECEBER';
  const titulo = despesa ? 'despesa' : 'receita';
  const emoji = despesa ? '💸' : '💰';
  const n = linhas.length;
  const total = linhas.reduce((a, l) => a + Number(l.valor || 0), 0);
  const cats = [...new Set(linhas.map((l) => l.categorias?.nome).filter(Boolean))];
  const semCategoria = linhas.some((l) => !l.categoria_id);

  const out = [];
  if (cartao) {
    // uma compra parcelada vira várias linhas em cartao_compras: avisa como UMA compra
    const l = linhas[0];
    out.push('💳 *Nova compra no cartão*');
    out.push(`📝 ${l.descricao} — *${brl(total)}*${n > 1 ? ` em ${n}x` : ''}`);
    out.push(`📅 Compra em ${dataBR(l.data_compra)} · 🧾 1ª fatura ${String(l.fatura_mes).slice(5, 7)}/${String(l.fatura_mes).slice(0, 4)}`);
  } else if (n === 1) {
    const l = linhas[0];
    out.push(`${emoji} *Nova ${titulo} registrada*`);
    out.push(`📝 ${l.descricao} — *${brl(l.valor)}*`);
    out.push(`📅 ${dataBR(l.data_vencimento)} · ${l.status === 'PAGO' ? (despesa ? '✅ Pago' : '✅ Recebido') : '⏳ Pendente'}`);
  } else {
    out.push(`${emoji} *${n} novas ${titulo}s registradas*`);
    linhas.slice(0, 6).forEach((l, i) => out.push(`${i + 1}. ${l.descricao} — *${brl(l.valor)}* · ${dataBR(l.data_vencimento)}`));
    if (n > 6) out.push(`… e mais ${n - 6}`);
    out.push(`🧮 Total: *${brl(total)}*`);
  }
  out.push(cats.length && !semCategoria ? `📂 Categoria: *${cats.join(', ')}*` : '📂 Categoria: _não definida_');
  out.push('');
  if (semCategoria) {
    out.push(`🤔 Em qual categoria devo lançar? Responda com o nome${sugestoes.length ? ` (ex.: ${sugestoes.slice(0, 4).join(', ')})` : ''}.`);
  } else {
    out.push('✏️ Quer mudar a categoria? É só responder com o nome da nova.');
  }
  const texto = out.join('\n');
  const memoria = `${texto}\n[ref: tabela ${tabela} | lançamentos ${linhas.map((l) => l.id).join(',')} | tipo: ${despesa ? 'DESPESA' : 'RECEITA'}]`;
  return { texto, memoria };
}

/** Junta mensagens seguidas do mesmo autor e garante que o histórico começa com o usuário (exigência dos provedores). */
export function prepararHistorico(linhas, maxChars = 4000) {
  const out = [];
  for (const l of linhas) {
    const content = String(l.content ?? '').slice(0, maxChars);
    if (!content.trim()) continue;
    const ult = out[out.length - 1];
    if (ult && ult.role === l.role) ult.content = `${ult.content}\n${content}`.slice(-maxChars);
    else out.push({ role: l.role, content });
  }
  if (out.length && out[0].role !== 'user') out.unshift({ role: 'user', content: '(conversa iniciada pelo sistema com um aviso ao usuário)' });
  return out;
}

/** Resumo de uma importação em massa (sem [ref]: são muitas linhas; o usuário pede ao agente para listar as sem categoria). */
export function montarAvisoImportacao({ total, despesas, receitas, semCategoria }) {
  const n = (v) => Math.max(0, Math.min(Number(v) || 0, 100000));
  const out = ['📥 *Importação concluída*', `✅ ${n(total)} lançamentos importados (💸 ${n(despesas)} despesas · 💰 ${n(receitas)} receitas)`];
  if (n(semCategoria) > 0) out.push(`📂 ${n(semCategoria)} ${n(semCategoria) === 1 ? 'ficou' : 'ficaram'} sem categoria. Quer que eu liste para você categorizar? É só responder *sim*.`);
  return out.join('\n');
}

const LIMITE_MIDIA = 6 * 1024 * 1024; // bytes (os provedores aceitam ~5 MB por imagem e mais por PDF)

/**
 * Baixa a imagem/PDF recebido pela UazAPI (POST {servidor}/message/download com o id da mensagem).
 * Devolve { ok, mime, base64 } ou { ok:false, motivo }. Nunca lança.
 */
export async function baixarMidia(cfg, ids, { audio = false } = {}) {
  let base;
  try { base = new URL(String(cfg?.url_envio ?? '')).origin; } catch { return { ok: false, motivo: 'sem servidor' }; }
  for (const id of ids ?? []) {
    try {
      const r = await fetch(`${base}${cfg.inbox_id ? '/messages/media' : '/message/download'}`, {
        method: 'POST',
        headers: cabecalhos(cfg),
        body: JSON.stringify(cfg.inbox_id ? (audio ? { message_id: id, audio_format: 'ogg' } : { message_id: id, base64: true }) : { id, return_base64: true, return_link: true }),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) { console.error('[whatsapp] download mídia', r.status); continue; }
      const j = await r.json().catch(() => ({}));
      let mime = String(j.mimetype ?? j.mimeType ?? j.mime_type ?? j.mime ?? '').toLowerCase();
      let b64 = j.base64Data ?? j.base64 ?? j.data ?? '';
      const link = j.fileURL ?? j.fileUrl ?? j.url ?? '';
      mime = mime.split(';')[0].trim();
      if (!b64 && typeof link === 'string' && /^https?:/.test(link)) {
        const f = await fetch(link, { signal: AbortSignal.timeout(20000) });
        if (f.ok) {
          const buf = Buffer.from(await f.arrayBuffer());
          if (buf.length > LIMITE_MIDIA) return { ok: false, motivo: 'grande' };
          b64 = buf.toString('base64'); mime = mime || (f.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
          if (!mime || mime === 'application/octet-stream') mime = /\.mp3(\?|$)/i.test(link) ? 'audio/mpeg' : /\.(ogg|opus)(\?|$)/i.test(link) ? 'audio/ogg' : mime;
        }
      }
      if (typeof b64 !== 'string' || !b64) continue;
      b64 = b64.replace(/^data:[^;]+;base64,/, '');
      if (b64.length * 0.75 > LIMITE_MIDIA) return { ok: false, motivo: 'grande' };
      if (!/^(image\/(jpeg|png|webp|gif)|application\/pdf|audio\/(ogg|opus|mpeg|mp3|mp4|aac|wav|x-wav|webm|flac|x-m4a|m4a))$/.test(mime)) return { ok: false, motivo: 'tipo' };
      if (mime.startsWith('audio/') && !audio) return { ok: false, motivo: 'tipo' };
      return { ok: true, mime, base64: b64 };
    } catch (e) { console.error('[whatsapp] download mídia erro', e.name); }
  }
  return { ok: false, motivo: 'falha' };
}

/* ───────────────────────── conexão da instância (QR Code) ───────────────────────── */

/** Chamada genérica à UazAPI no mesmo servidor do webhook de envio. Nunca lança: { ok, status, json, detalhe }. */
export async function chamarUazapi(cfg, metodo, caminho, corpo) {
  let base;
  try { base = new URL(String(cfg?.url_envio ?? '')).origin; } catch { return { ok: false, status: 0, json: {}, detalhe: 'Cadastre e salve a URL do servidor da UazAPI antes.' }; }
  if (!cfg?.token) return { ok: false, status: 0, json: {}, detalhe: 'Cadastre e salve o token da instância antes.' };
  try {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: cabecalhos(cfg),
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(20000),
    });
    const bruto = await r.text().catch(() => '');
    let json = {};
    try { json = JSON.parse(bruto); } catch { /* resposta não-JSON */ }
    if (!r.ok) console.error('[whatsapp] uazapi', caminho, r.status, bruto.slice(0, 200));
    const detalhe = r.ok ? '' : String(json?.error ?? json?.message ?? bruto).slice(0, 300);
    return { ok: r.ok, status: r.status, json, detalhe };
  } catch (e) {
    console.error('[whatsapp] uazapi erro', caminho, e.name, e.message);
    return { ok: false, status: 0, json: {}, detalhe: e.name === 'TimeoutError' ? 'O servidor da UazAPI demorou demais.' : e.message };
  }
}

/** Resume a resposta de /instance/connect e /instance/status: { estado, qrcode, paircode, numero, nome }. */
export function lerInstancia(json) {
  const inst = json?.instance && typeof json.instance === 'object' ? json.instance : (json ?? {});
  const status = String(inst.status ?? json?.status ?? '').toLowerCase();
  const conectado = json?.connected === true || json?.status?.connected === true || status === 'connected';
  const estado = conectado ? 'conectado' : status === 'connecting' || inst.qrcode || json?.qrcode ? 'conectando' : 'desconectado';
  let qrcode = [inst.qrcode, inst.qr_code, json?.qrcode, json?.qr_code].find((v) => typeof v === 'string' && v) ?? '';
  if (qrcode && !/^data:image\//.test(qrcode)) qrcode = /^[A-Za-z0-9+/=\s]+$/.test(qrcode) ? `data:image/png;base64,${qrcode.replace(/\s/g, '')}` : '';
  const jid = String(json?.jid ?? json?.status?.jid ?? inst.owner ?? '');
  const numero = soDigitos(inst.phone ?? json?.phone ?? jid.split('@')[0].split(':')[0]);
  return {
    estado,
    qrcode: estado === 'conectado' ? '' : qrcode,
    paircode: estado === 'conectado' ? '' : String(inst.paircode ?? inst.pair_code ?? json?.paircode ?? json?.pair_code ?? ''),
    numero,
    nome: String(inst.profileName ?? inst.profile_name ?? json?.profileName ?? json?.profile_name ?? ''),
  };
}

/* ───────────────────────── áudio → texto ───────────────────────── */
/** Transcreve com o Gemini (aceita áudio direto). Devolve o texto ou ''. Nunca lança. */
async function transcreverComGemini(chave, mime, base64) {
  const mimeGemini = mime === 'audio/mpeg' ? 'audio/mp3' : mime === 'audio/opus' ? 'audio/ogg' : mime;
  for (const modelo of ['gemini-2.5-flash', 'gemini-2.5-flash-lite']) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': chave, 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mimeGemini, data: base64 } },
            { text: 'Transcreva fielmente este áudio (português do Brasil). Responda SOMENTE com o texto falado, sem comentários nem aspas. Se não houver fala compreensível, responda exatamente: [inaudível]' }] }],
          generationConfig: { maxOutputTokens: 1000, temperature: 0 },
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) { console.error('[whatsapp] transcrição Gemini', modelo, r.status); if (r.status === 429 || r.status >= 500) continue; return ''; }
      const j = await r.json();
      const t = (j.candidates?.[0]?.content?.parts ?? []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join(' ').trim();
      return /^\[?inaudível\]?$/i.test(t) ? '' : t;
    } catch (e) { console.error('[whatsapp] transcrição erro', e.name); }
  }
  return '';
}

/**
 * Áudio recebido → texto. 1) baixa o áudio e transcreve com a chave do Gemini (a do agente de IA, se houver);
 * 2) plano B: a transcrição da própria caixa de entrada (precisa da chave da OpenAI configurada lá).
 * Devolve { ok, texto } ou { ok:false, motivo }. Nunca lança.
 */
export async function transcreverAudio(cfg, ids, chaveGemini) {
  if (chaveGemini) {
    const arq = await baixarMidia(cfg, ids, { audio: true });
    if (arq.ok) {
      const t = await transcreverComGemini(chaveGemini, arq.mime, arq.base64);
      if (t) return { ok: true, texto: t.slice(0, 2000) };
    } else if (arq.motivo === 'grande') return { ok: false, motivo: 'grande' };
  }
  if (cfg?.inbox_id && cfg?.token) {
    let base; try { base = new URL(String(cfg.url_envio ?? '')).origin; } catch { return { ok: false, motivo: 'falha' }; }
    for (const id of ids ?? []) {
      try {
        const r = await fetch(`${base}/messages/media`, { method: 'POST', headers: cabecalhos(cfg), body: JSON.stringify({ message_id: id, transcribe: true }), signal: AbortSignal.timeout(30000) });
        if (!r.ok) { console.error('[whatsapp] transcrição da caixa', r.status); continue; }
        const j = await r.json().catch(() => ({}));
        if (typeof j.transcription === 'string' && j.transcription.trim()) return { ok: true, texto: j.transcription.trim().slice(0, 2000) };
      } catch (e) { console.error('[whatsapp] transcrição da caixa erro', e.name); }
    }
  }
  return { ok: false, motivo: 'falha' };
}
