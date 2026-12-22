/* global Buffer */
// Funções do servidor para o WhatsApp via UazAPI (usadas só por api/whatsapp.js — nunca importe isto no navegador).
//
// Tudo que depende do formato da UazAPI está concentrado em DUAS funções, para ajustar em um lugar só:
//   - enviarTexto(): como a mensagem sai   (POST JSON { number, text } com o cabeçalho "token")
//   - extrairMensagem(): como a mensagem chega (webhook de eventos "messages")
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

/** Endpoint de envio: aceita a URL completa ou só o endereço do servidor (aí completa com /send/text). */
export function urlDeEnvio(url) {
  const u = String(url ?? '').trim();
  if (!u) return '';
  try {
    const p = new URL(u);
    return p.pathname === '/' || p.pathname === '' ? `${p.origin}/send/text${p.search}` : u;
  } catch { return ''; }
}

/** Envia um texto. Devolve { ok, status, detalhe } — nunca lança. */
export async function enviarTexto(cfg, numero, texto) {
  const url = urlDeEnvio(cfg?.url_envio);
  if (!url || !cfg?.token) return { ok: false, status: 0, detalhe: 'Webhook de envio ou token não configurados.' };
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', token: cfg.token },
      body: JSON.stringify({ number: soDigitos(numero), text: String(texto).slice(0, 3800) }),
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

  const m = body?.message ?? body?.data?.message ?? body?.data ?? body ?? {};
  const chatid = primeiraString(m.chatid, m.chatId, m.chat?.id, body?.chat?.wa_chatid, body?.chat?.id);

  if (m.fromMe === true || m.key?.fromMe === true) return { ignorar: 'mensagem própria' };
  if (m.wasSentByApi === true) return { ignorar: 'enviada pela API' };
  if (m.isGroup === true || /@g\.us$/.test(chatid)) return { ignorar: 'grupo' };

  const candidatos = [m.sender_pn, m.senderPn, chatid, m.sender, m.from, body?.chat?.phone]
    .filter((v) => typeof v === 'string' && v && !/@lid$/.test(v));
  const telefones = [...new Set(candidatos.map((v) => soDigitos(String(v).split('@')[0])).filter((d) => d.length >= 10 && d.length <= 15))];

  const texto = primeiraString(
    m.text, typeof m.content === 'string' ? m.content : m.content?.text, m.body, m.conversation,
    m.message?.conversation, m.extendedTextMessage?.text, m.message?.extendedTextMessage?.text,
  ).trim();

  const tipo = String(m.messageType ?? m.type ?? '');
  const mime = String(primeiraString(m.mimetype, m.mimeType, m.content?.mimetype, m.content?.mimeType)).toLowerCase();
  const t = `${tipo} ${mime}`.toLowerCase();
  let midia = null; // { rotulo, suportada }
  if (/image|sticker/.test(t)) midia = { rotulo: 'imagem', suportada: !/sticker/.test(t) };
  else if (/document|pdf/.test(t)) midia = { rotulo: 'documento', suportada: !mime || mime.includes('pdf') };
  else if (/audio|ptt|voice/.test(t)) midia = { rotulo: 'áudio', suportada: false };
  else if (/video/.test(t)) midia = { rotulo: 'vídeo', suportada: false };
  const idsMidia = [...new Set([m.messageid, m.id, m.messageId, m.key?.id].filter((v) => typeof v === 'string' && v))];
  const msgId = primeiraString(m.messageid, m.messageId, m.id, m.key?.id)
    || `${chatid}:${m.messageTimestamp ?? m.timestamp ?? ''}:${texto.slice(0, 40)}`;

  return { telefones, texto, msgId: String(msgId).slice(0, 200), tipo, semTexto: !texto, midia, idsMidia };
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
export async function baixarMidia(cfg, ids) {
  let base;
  try { base = new URL(String(cfg?.url_envio ?? '')).origin; } catch { return { ok: false, motivo: 'sem servidor' }; }
  for (const id of ids ?? []) {
    try {
      const r = await fetch(`${base}/message/download`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', token: cfg.token },
        body: JSON.stringify({ id, return_base64: true, return_link: true }),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) { console.error('[whatsapp] download mídia', r.status); continue; }
      const j = await r.json().catch(() => ({}));
      let mime = String(j.mimetype ?? j.mimeType ?? j.mime ?? '').toLowerCase();
      let b64 = j.base64Data ?? j.base64 ?? j.data ?? '';
      const link = j.fileURL ?? j.fileUrl ?? j.url ?? '';
      if (!b64 && typeof link === 'string' && /^https?:/.test(link)) {
        const f = await fetch(link, { signal: AbortSignal.timeout(20000) });
        if (f.ok) {
          const buf = Buffer.from(await f.arrayBuffer());
          if (buf.length > LIMITE_MIDIA) return { ok: false, motivo: 'grande' };
          b64 = buf.toString('base64'); mime = mime || (f.headers.get('content-type') ?? '').split(';')[0].toLowerCase();
        }
      }
      if (typeof b64 !== 'string' || !b64) continue;
      b64 = b64.replace(/^data:[^;]+;base64,/, '');
      if (b64.length * 0.75 > LIMITE_MIDIA) return { ok: false, motivo: 'grande' };
      if (!/^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(mime)) return { ok: false, motivo: 'tipo' };
      return { ok: true, mime, base64: b64 };
    } catch (e) { console.error('[whatsapp] download mídia erro', e.name); }
  }
  return { ok: false, motivo: 'falha' };
}
