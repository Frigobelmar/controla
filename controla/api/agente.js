// Agente IA do Controla+ (chat do app): o Claude/Gemini opera os dados DA CONTA de quem está logado.
// Toda a lógica (ferramentas, provedores, plano B, prompt) fica em src/lib/agenteCore.js e é compartilhada
// com o agente do WhatsApp (api/whatsapp.js).
//
// Segurança: o usuário é identificado pelo token de login (JWT do Supabase), validado no servidor; toda consulta/
// alteração é filtrada por user_id = usuário do token; excluir exige confirmação explícita na conversa.
// Qual IA usa (Claude ou Gemini) e a chave vêm da tela de administração (config_ia) ou das variáveis de ambiente.
import { createClient } from '@supabase/supabase-js';
import { resolverIA, criarAdaptador, conversar, mensagemDeErro, MODELO_PADRAO, MAX_MENSAGENS, MAX_CHARS_MENSAGEM } from '../src/lib/agenteCore.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) {
    return res.status(503).json({ error: 'agente_nao_configurado', mensagem: 'O Agente IA ainda não foi configurado no servidor.' });
  }

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Faça login para usar o Agente IA.' });

  const sb = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await sb.auth.getUser(token);
  if (authError || !auth?.user) return res.status(401).json({ error: 'Sessão inválida. Entre novamente.' });
  const user = auth.user;

  const ia = await resolverIA(url, user.id);

  // teste de conexão (só administradores): faz uma chamada real com as ferramentas, para validar chave e modelo
  if (req.body?.teste === true) {
    const { data: ehAdmin } = await sb.rpc('is_admin');
    if (ehAdmin !== true) return res.status(403).json({ error: 'Somente administradores.' });
    if (!ia.provider) return res.status(200).json({ ok: false, painel: ia.painel, erro: 'Nenhuma chave cadastrada.' });
    try {
      const ad = criarAdaptador(ia);
      const msgs = ad.iniciar([{ role: 'user', content: 'Responda apenas: ok' }]);
      await ad.passo('Responda de forma curta.', msgs);
      return res.status(200).json({ ok: true, provider: ia.provider, modelo: ia.modelo || MODELO_PADRAO[ia.provider], fonte: ia.fonte, painel: ia.painel });
    } catch (err) {
      return res.status(200).json({ ok: false, provider: ia.provider, modelo: ia.modelo || MODELO_PADRAO[ia.provider], fonte: ia.fonte, painel: ia.painel, erro: err.detalhe || err.message });
    }
  }

  if (!ia.provider) {
    return res.status(503).json({ error: 'agente_nao_configurado', mensagem: 'O Agente IA ainda não foi configurado. Peça ao administrador para cadastrar a chave da IA.' });
  }
  if (!ia.podeUsar) {
    return res.status(403).json({ error: 'agente_indisponivel', mensagem: 'O Agente IA não está liberado para a sua conta no momento.' });
  }

  const entrada = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const historico = entrada
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_MENSAGENS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS_MENSAGEM) }));
  while (historico.length && historico[0].role !== 'user') historico.shift();
  if (!historico.length || historico[historico.length - 1].role !== 'user') return res.status(400).json({ error: 'Envie uma mensagem.' });

  const nome = (user.user_metadata?.full_name || '').split(' ')[0];
  try {
    const r = await conversar({ sb, uid: user.id, nome, historico, ia, canal: 'app' });
    return res.status(200).json(r);
  } catch (err) {
    console.error('Erro no agente:', err.message);
    return res.status(502).json({ error: mensagemDeErro(err), acoes: err.acoes ?? [], alterou: err.alterou ?? false });
  }
}
