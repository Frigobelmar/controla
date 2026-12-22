// Agente do WhatsApp do Controla+ (UazAPI). Uma única função com três usos:
//
//  1) POST /api/whatsapp?s=SEGREDO            ← webhook de ENTRADA da UazAPI (mensagem recebida do usuário):
//     identifica a conta pelo número, roda o MESMO agente do chat do app e responde pelo WhatsApp.
//  2) POST /api/whatsapp  { acao: 'notificar', ids } + Authorization: Bearer <JWT>
//     ← chamado pelo app após salvar lançamentos: avisa o usuário no WhatsApp e pergunta a categoria.
//  3) POST /api/whatsapp  { acao: 'teste', numero } + Authorization (só administrador)
//     ← botão "Enviar mensagem de teste" do painel.
//     { acao: 'teste_botoes', numero }: manda os 3 formatos de botão/menu e mostra o resultado de cada um.
//  4) POST /api/whatsapp  { acao: 'qr_conectar' | 'qr_status' | 'qr_desconectar' | 'registrar_webhook' } + Authorization (só administrador)
//     ← conexão do número por QR Code e registro automático do webhook de entrada, no painel.
//
// Segurança: o webhook de entrada exige o segredo (gerado no painel); só números cadastrados e ativos em
// whatsapp_usuarios são atendidos (os demais são ignorados em silêncio); o agente roda com user_id fixado
// na conta do número (as ferramentas filtram por user_id); mensagens repetidas são descartadas pelo id.
import { createClient } from '@supabase/supabase-js';
import { resolverIA, conversar, mensagemDeErro, MAX_MENSAGENS, MAX_CHARS_MENSAGEM } from '../src/lib/agenteCore.js';
import {
  soDigitos, segredoConfere, variantesTelefone, enviarTexto, urlDeEnvio,
  extrairMensagem, montarAvisoLancamentos, montarAvisoImportacao, prepararHistorico, baixarMidia,
  chamarUazapi, lerInstancia, rotasUazapi, corpoWebhook, escolherBotoes, RODAPE_BOTOES, transcreverAudio, testarInterativos,
} from '../src/lib/whatsappCore.js';

export const config = { maxDuration: 60 };

const OPCOES = { auth: { persistSession: false, autoRefreshToken: false } };
const JANELA_HISTORICO_MS = 48 * 60 * 60 * 1000;
const ATALHOS_BOTOES = {
  novo_lancamento: 'Quero fazer um novo lançamento. Explique em poucas linhas como informar (valor, descrição, se já pagou ou vai vencer) com 2 ou 3 exemplos curtos, e espere eu dizer. Não registre nada agora.',
  editar_lancamento: 'Quero editar o lançamento que acabei de registrar (o [ref] da sua última mensagem indica qual). Pergunte o que devo alterar (valor, descrição, data, categoria, status ou forma de pagamento) e só altere depois da minha resposta.',
  excluir_lancamento: 'Quero excluir o lançamento que acabei de registrar (o [ref] da sua última mensagem indica qual). Mostre o que será apagado e peça minha confirmação antes de excluir.',
  criar_categoria: 'Quero criar uma categoria nova para o lançamento que acabei de registrar (o [ref] da sua última mensagem indica qual). Pergunte o nome da categoria (sugira 2 ou 3) e, quando eu responder, crie e aplique no lançamento.',
  escolher_categoria: 'Quero escolher a categoria do lançamento que acabei de registrar (o [ref] da sua última mensagem indica qual). Liste as minhas categorias do tipo certo para eu escolher.',
  confirmar_sim: 'Sim, pode confirmar.',
  confirmar_nao: 'Não, cancele. Não faça a alteração.',
  ver_resumo: 'Me mostre o resumo financeiro do mês atual: receitas, despesas, saldo e o que vence nos próximos dias.',
};

export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ ok: true, servico: 'controla-whatsapp' }); // só para conferir a URL
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon) return res.status(503).json({ error: 'servidor_nao_configurado' });
  if (!service) return res.status(503).json({ error: 'Defina SUPABASE_SERVICE_ROLE_KEY no servidor (.env e Vercel).' });

  const adm = createClient(url, service, OPCOES);
  const { data: cfg, error: cfgErro } = await adm.rpc('whatsapp_config_servidor');
  if (cfgErro || !cfg) {
    console.error('[whatsapp] config:', cfgErro?.message);
    return res.status(503).json({ error: 'Rode o whatsapp_agente.sql no Supabase.' });
  }

  const ctx = { req, res, url, anon, adm, cfg };
  return segredoDaUrl(req) !== null ? webhookDeEntrada(ctx) : acaoDoApp(ctx);
}

const segredoDaUrl = (req) => req.query?.s ?? new URL(req.url, 'http://x').searchParams.get('s');

const corpoJson = (req) => {
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return req.body ?? {};
};

/* ───────────────────────── 1) mensagem recebida ───────────────────────── */
async function webhookDeEntrada({ req, res, url, adm, cfg }) {
  if (!segredoConfere(segredoDaUrl(req), cfg.segredo)) return res.status(401).json({ error: 'segredo inválido' });
  if (!cfg.ativo) return res.status(200).json({ ignorado: 'desativado' });

  const body = corpoJson(req);
  const msg = extrairMensagem(body);
  const m0 = body?.message ?? body?.data ?? body ?? {};
  // só estrutura (sem conteúdo nem número) nos logs, para ajustar o mapeamento de campos se preciso
  console.log('[whatsapp] entrada', JSON.stringify({ evento: body?.EventType ?? body?.event ?? null, campos: Object.keys(m0).slice(0, 40), ignorar: msg.ignorar ?? null, telefones: msg.telefones?.length ?? 0 }));
  if (msg.ignorar) { console.log('[whatsapp] ignorado:', msg.ignorar); return res.status(200).json({ ignorado: msg.ignorar }); }

  // quem é? (número cadastrado e ativo; desconhecidos são ignorados em silêncio)
  const variantes = (msg.telefones ?? []).flatMap(variantesTelefone);
  if (!variantes.length) { console.log('[whatsapp] ignorado: sem número (o remetente veio sem telefone, só com LID?)'); return res.status(200).json({ ignorado: 'sem número' }); }
  const { data: vinculos } = await adm.from('whatsapp_usuarios').select('user_id, phone, nome, ativo').in('phone', variantes).limit(1);
  const vinculo = vinculos?.[0];
  if (!vinculo || vinculo.ativo === false) {
    console.log('[whatsapp] ignorado: número não cadastrado ou inativo em whatsapp_usuarios (final', (msg.telefones ?? []).map((t) => t.slice(-4)).join(','), ')');
    return res.status(200).json({ ignorado: 'número não cadastrado' });
  }
  const uid = vinculo.user_id;
  // responde ao número exato que escreveu (o WhatsApp às vezes usa a forma sem o 9º dígito); cai no cadastrado se não achar
  const destino = (msg.telefones ?? []).find((t) => variantesTelefone(t).includes(vinculo.phone)) ?? vinculo.phone;
  const responder = (texto, opcoes) => enviarTexto(cfg, destino, texto, opcoes);

  const midia = msg.midia;
  if ((midia && !midia.suportada) || (!midia && msg.semTexto)) {
    await responder(`🙂 Não consigo abrir ${midia ? `${midia.rotulo === 'imagem' ? 'esta' : 'este'} ${midia.rotulo}` : 'este tipo de mensagem'} ainda. Envie *texto*, uma *foto* ou um *PDF* de comprovante/boleto. Ex.: _paguei 50 no mercado_.`);
    return res.status(200).json({ ok: true, tipo: msg.tipo });
  }

  // descarta mensagem repetida ANTES de rodar o agente (a UazAPI pode reentregar o webhook)
  // toque nos botões enviados junto das respostas: vira um pedido claro para o agente
  let texto = (ATALHOS_BOTOES[msg.opcaoId] ?? msg.texto).slice(0, MAX_CHARS_MENSAGEM);
  const textoMemoria = midia ? `📎 [arquivo enviado: ${midia.rotulo}] ${texto}`.trim() : texto; // o arquivo em si não fica guardado
  const agora = new Date().toISOString();
  const { error: dupErro } = await adm.from('whatsapp_mensagens').insert([{ user_id: uid, role: 'user', content: textoMemoria, msg_id: msg.msgId, created_at: agora }]);
  if (dupErro) {
    if (dupErro.code === '23505') return res.status(200).json({ ignorado: 'mensagem repetida' });
    console.error('[whatsapp] memória:', dupErro.message);
    return res.status(200).json({ erro: 'memoria_indisponivel' });
  }

  const ia = await resolverIA(url, uid);
  if (!ia.provider) { await responder('⚠️ O Agente IA ainda não foi configurado. Fale com o administrador do Controla+.'); return res.status(200).json({ ok: true }); }
  if (!ia.podeUsar) { await responder('⚠️ O Agente IA não está liberado para a sua conta no momento.'); return res.status(200).json({ ok: true }); }

  let anexo = null;
  if (midia?.audio) {
    // áudio vira texto (Gemini do agente de IA ou transcrição da caixa de entrada) e segue o fluxo normal de mensagem
    const chaveGemini = ia.provider === 'gemini' ? ia.chave : ia.alternativa?.provider === 'gemini' ? ia.alternativa.chave : null;
    const tr = await transcreverAudio(cfg, msg.idsMidia, chaveGemini);
    if (!tr.ok) {
      await responder(tr.motivo === 'grande' ? '⚠️ Esse áudio é grande demais. Mande um mais curto ou escreva o pagamento.'
        : '⚠️ Não consegui entender o áudio. Tente gravar de novo (mais perto e sem ruído) ou escreva o pagamento (ex.: _paguei 50 no mercado_).');
      return res.status(200).json({ ok: true, midia: 'audio_sem_transcricao' });
    }
    texto = `🎤 ${tr.texto}`;
    await adm.from('whatsapp_mensagens').update({ content: texto }).eq('user_id', uid).eq('msg_id', msg.msgId); // a memória guarda o que foi dito, não "arquivo enviado"
  } else if (midia) {
    const arq = await baixarMidia(cfg, msg.idsMidia);
    if (!arq.ok) {
      await responder(arq.motivo === 'grande' ? '⚠️ Esse arquivo é grande demais (máximo ~5 MB). Envie uma foto menor ou digite o pagamento.'
        : arq.motivo === 'tipo' ? '⚠️ Só consigo ler foto (JPG/PNG/WEBP) e PDF. Envie nesse formato ou digite o pagamento.'
        : '⚠️ Não consegui abrir o arquivo. Tente enviar de novo ou digite o pagamento (ex.: _paguei 50 no mercado_).');
      return res.status(200).json({ ok: true, midia: arq.motivo });
    }
    anexo = { mime: arq.mime, base64: arq.base64 };
  }

  const desde = new Date(Date.now() - JANELA_HISTORICO_MS).toISOString();
  // histórico = tudo até a ÚLTIMA resposta do agente + só a mensagem atual. Mensagens enviadas em rajada, ainda sem
  // resposta, são tratadas pela execução delas — se entrassem aqui, o agente repetiria o pedido (ex.: lançar duas vezes).
  const { data: recentes } = await adm.from('whatsapp_mensagens').select('role, content, created_at')
    .eq('user_id', uid).gte('created_at', desde).lt('created_at', agora).order('created_at', { ascending: false }).limit(MAX_MENSAGENS);
  const anteriores = (recentes ?? []).reverse();
  const ultimaResposta = anteriores.map((r) => r.role).lastIndexOf('assistant');
  const historico = prepararHistorico([...anteriores.slice(0, ultimaResposta + 1), { role: 'user', content: anexo ? `(O usuário enviou ${midia.rotulo === 'imagem' ? 'uma' : 'um'} ${midia.rotulo} em anexo${texto ? ` com a legenda: "${texto}"` : ' sem legenda'}. Leia o arquivo e registre o pagamento.)` : texto }], MAX_CHARS_MENSAGEM);
  if (anexo) historico[historico.length - 1].anexo = anexo;

  const nome = String(vinculo.nome || '').split(' ')[0];
  let resposta, falhou = false, registrados = [];
  try {
    ({ reply: resposta, registrados = [] } = await conversar({ sb: adm, uid, nome, historico, ia, canal: 'whatsapp' }));
  } catch (err) {
    console.error('[whatsapp] agente:', err.message);
    resposta = `⚠️ ${mensagemDeErro(err)}`;
    falhou = true;
  }

  // botões escolhidos pelo agente (linha [[botoes: ...]] sai do texto); sem escolha, o padrão do contexto
  const { texto: textoFinal, botoes, lista } = escolherBotoes(resposta, { falhou, registrou: registrados.length > 0 });
  // a memória guarda quais lançamentos acabaram de ser criados, para "Editar/Excluir/Criar categoria" saberem a quem se referem
  const ref = registrados.length ? `\n[ref: tabela ${registrados[0].tabela} | lançamentos ${registrados.flatMap((r) => r.ids).join(',')} | tipo: ${registrados[0].tipo}]` : '';
  await adm.from('whatsapp_mensagens').insert([{ user_id: uid, role: 'assistant', content: textoFinal + ref }]);
  const envio = await responder(textoFinal, botoes || lista ? { botoes, lista, rodape: RODAPE_BOTOES } : undefined);
  return res.status(200).json({ ok: true, enviado: envio.ok });
}

/* ───────────────────────── 2) e 3) ações do app (com login) ───────────────────────── */
async function acaoDoApp({ req, res, url, anon, adm, cfg }) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const sb = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, ...OPCOES });
  const { data: auth, error: authErro } = await sb.auth.getUser(token);
  if (authErro || !auth?.user) return res.status(401).json({ error: 'Sessão inválida. Entre novamente.' });
  const uid = auth.user.id;
  const body = corpoJson(req);

  if (['teste', 'teste_botoes', 'qr_conectar', 'qr_status', 'qr_desconectar', 'registrar_webhook'].includes(body.acao)) {
    const { data: ehAdmin } = await sb.rpc('is_admin');
    if (ehAdmin !== true) return res.status(403).json({ error: 'Somente administradores.' });
  }

  if (body.acao === 'qr_conectar' || body.acao === 'qr_status' || body.acao === 'qr_desconectar') {
    const rotas = rotasUazapi(cfg);
    let r;
    if (body.acao === 'qr_status') r = await chamarUazapi(cfg, 'GET', rotas.status);
    else if (body.acao === 'qr_desconectar') {
      r = await chamarUazapi(cfg, 'POST', rotas.desconectar, {});
      if (r.ok) r = await chamarUazapi(cfg, 'GET', rotas.status);
    } else {
      // sem número: gera o QR Code. Com número (com DDD): gera o código de pareamento (alternativa ao QR).
      const numero = soDigitos(body.numero);
      const corpo = numero ? { phone: numero.length === 10 || numero.length === 11 ? `55${numero}` : numero } : {};
      r = await chamarUazapi(cfg, 'POST', rotas.conectar, corpo);
    }
    if (!r.ok) return res.status(200).json({ ok: false, status: r.status, detalhe: r.detalhe });
    return res.status(200).json({ ok: true, ...lerInstancia(r.json) });
  }

  if (body.acao === 'registrar_webhook') {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (!host) return res.status(200).json({ ok: false, detalhe: 'Não foi possível descobrir o endereço do sistema.' });
    const proto = req.headers['x-forwarded-proto'] || (/^(localhost|127\.)/.test(host) ? 'http' : 'https');
    const r = await chamarUazapi(cfg, 'POST', rotasUazapi(cfg).webhook, corpoWebhook(cfg, `${proto}://${host}/api/whatsapp?s=${cfg.segredo}`));
    return res.status(200).json({ ok: r.ok, status: r.status, detalhe: r.detalhe });
  }

  if (body.acao === 'teste' || body.acao === 'teste_botoes') {
    if (!urlDeEnvio(cfg.url_envio, cfg.inbox_id) || !cfg.token) return res.status(200).json({ ok: false, detalhe: 'Cadastre e salve a URL do webhook e o token antes de testar.' });
    let numero = soDigitos(body.numero);
    if (!numero) {
      const { data: meu } = await adm.from('whatsapp_usuarios').select('phone').eq('user_id', uid).maybeSingle();
      numero = meu?.phone ?? '';
    }
    if (numero.length === 10 || numero.length === 11) numero = `55${numero}`;
    if (numero.length < 12) return res.status(200).json({ ok: false, detalhe: 'Informe o número de destino (com DDD) ou conecte o seu WhatsApp em Ajustes.' });
    if (body.acao === 'teste_botoes') {
      const resultados = await testarInterativos(cfg, numero);
      return res.status(200).json({ ok: resultados.every((x) => x.ok), resultados, numero_final: numero.slice(-4) });
    }
    const r = await enviarTexto(cfg, numero, '✅ *Controla+ conectado!*\nO agente do WhatsApp já pode enviar mensagens para você. 🎉');
    return res.status(200).json({ ok: r.ok, status: r.status, detalhe: r.detalhe, numero_final: numero.slice(-4) });
  }

  if (body.acao === 'resumo_importacao') {
    const pode = await podeAvisar(adm, cfg, uid);
    if (!pode.ok) return res.status(200).json({ enviado: false, motivo: pode.motivo });
    const envio = await enviarTexto(cfg, pode.phone, montarAvisoImportacao(body));
    return res.status(200).json({ enviado: envio.ok });
  }

  if (body.acao === 'notificar') {
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))].slice(0, 50);
    if (!ids.length) return res.status(400).json({ error: 'Informe os lançamentos.' });
    const pode = await podeAvisar(adm, cfg, uid);
    if (!pode.ok) return res.status(200).json({ enviado: false, motivo: pode.motivo });
    const vinculo = { phone: pode.phone };

    const tabela = body.tabela === 'cartao_compras' ? 'cartao_compras' : 'transacoes_financeiras';
    let linhas;
    if (tabela === 'cartao_compras') {
      const { data, error } = await sb.from('cartao_compras')
        .select('id, descricao, valor, data_compra, fatura_mes, categoria_id, parcela')
        .eq('user_id', uid).in('id', ids).order('parcela', { ascending: true });
      if (error || !data?.length) return res.status(200).json({ enviado: false, motivo: 'compras não encontradas' });
      const catIds = [...new Set(data.map((c) => c.categoria_id).filter(Boolean))];
      const { data: nomes } = catIds.length ? await sb.from('categorias').select('id, nome').eq('user_id', uid).in('id', catIds) : { data: [] };
      linhas = data.map((c) => ({ ...c, tipo: 'PAGAR', categorias: nomes?.find((n) => String(n.id) === String(c.categoria_id)) ?? null }));
    } else {
      const { data, error } = await sb.from('transacoes_financeiras')
        .select('id, descricao, valor, tipo, status, data_vencimento, categoria_id, categorias(nome)')
        .eq('user_id', uid).in('id', ids).order('data_vencimento', { ascending: true });
      if (error || !data?.length) return res.status(200).json({ enviado: false, motivo: 'lançamentos não encontrados' });
      linhas = data;
    }

    const tipoCat = linhas[0].tipo === 'RECEBER' ? 'RECEITA' : 'DESPESA';
    const { data: cats } = await sb.from('categorias').select('nome').eq('user_id', uid).eq('tipo', tipoCat).order('nome').limit(6);
    const { texto, memoria } = montarAvisoLancamentos(linhas, (cats ?? []).map((c) => c.nome), tabela);

    const envio = await enviarTexto(cfg, vinculo.phone, texto);
    if (!envio.ok) return res.status(200).json({ enviado: false, motivo: 'falha no envio', status: envio.status });
    // o aviso entra na memória da conversa (com os ids) para a resposta "mercado" saber a qual lançamento se refere
    await adm.from('whatsapp_mensagens').insert([{ user_id: uid, role: 'assistant', content: memoria }]);
    return res.status(200).json({ enviado: true });
  }

  return res.status(400).json({ error: 'Ação inválida.' });
}

/** Pode avisar este usuário? (config do admin, WhatsApp conectado, avisos ligados no WhatsApp e em Ajustes) */
async function podeAvisar(adm, cfg, uid) {
  if (!cfg.ativo || !cfg.notificar_lancamentos || !urlDeEnvio(cfg.url_envio, cfg.inbox_id) || !cfg.token) return { ok: false, motivo: 'avisos desativados' };
  const { data: v } = await adm.from('whatsapp_usuarios').select('phone, ativo, notificar').eq('user_id', uid).maybeSingle();
  if (!v || v.ativo === false || v.notificar === false) return { ok: false, motivo: 'whatsapp não conectado' };
  // o toggle "Alertas via WhatsApp" de Ajustes (preferencias_usuario.whatzap): só vale se foi desligado de forma explícita
  const { data: p } = await adm.from('preferencias_usuario').select('whatzap').eq('user_id', uid).maybeSingle();
  if (p && (p.whatzap === false || p.whatzap === 'false')) return { ok: false, motivo: 'alertas desligados em Ajustes' };
  return { ok: true, phone: v.phone };
}
