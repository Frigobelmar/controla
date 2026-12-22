# Diretriz: Agente do WhatsApp (UazAPI)

**Código:** `api/whatsapp.js` (função única), `src/lib/whatsappCore.js` (envio/leitura UazAPI), `src/lib/agenteCore.js` (agente compartilhado com o chat do app), `src/pages/AdminWhatsApp.jsx` (aba do admin), `whatsapp_agente.sql`.

## Fluxos
1. **Entrada:** UazAPI → `POST /api/whatsapp?s=<segredo>` → número → conta (`whatsapp_usuarios.phone`) → agente (canal `whatsapp`) → resposta via `enviarTexto`.
2. **Aviso de lançamento:** `saveTransaction` (src/lib/database.js) chama `notificarLancamentosWhatsapp(ids)` → `/api/whatsapp {acao:'notificar'}` → mensagem com pergunta de categoria; fica em `whatsapp_mensagens` com `[ref: lançamentos <ids>]` para o agente aplicar a categoria na resposta.
3. **Teste:** botão do admin → `{acao:'teste'}`.

## Se a UazAPI mudar de formato
Só duas funções: `enviarTexto()` (saída: POST JSON `{number,text}` + cabeçalho `token`) e `extrairMensagem()` (entrada: evento `messages`). O log `[whatsapp] entrada` mostra os campos recebidos (sem conteúdo).

## Variáveis
`SUPABASE_SERVICE_ROLE_KEY` obrigatória no servidor (Vercel + .env). URL de envio e token ficam em `config_whatsapp` (painel admin).
