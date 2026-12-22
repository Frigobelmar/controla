import { supabase } from './supabase';

// Fire-and-forget: qualquer falha é silenciosa — nunca atrapalha o salvamento do lançamento.
function chamar(corpo) {
  (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) return;
      await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo),
        keepalive: true,
      });
    } catch { /* silencioso */ }
  })();
}

/**
 * Pede ao servidor para avisar no WhatsApp do usuário que novos lançamentos foram salvos (e perguntar a categoria).
 * tabela: 'transacoes_financeiras' (padrão) | 'cartao_compras'.
 */
export function notificarLancamentosWhatsapp(ids, tabela = 'transacoes_financeiras') {
  const lista = (Array.isArray(ids) ? ids : [ids]).filter(Boolean).map(String);
  if (lista.length) chamar({ acao: 'notificar', tabela, ids: lista });
}

/** Importação em massa: UM resumo (nunca uma mensagem por linha). */
export function notificarImportacaoWhatsapp({ total, despesas, receitas, semCategoria }) {
  if (total > 0) chamar({ acao: 'resumo_importacao', total, despesas, receitas, semCategoria });
}
