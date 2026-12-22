# Diretriz: Agente do WhatsApp (UazAPI)

**Código:** `api/whatsapp.js` (função única), `src/lib/whatsappCore.js` (envio/leitura UazAPI), `src/lib/agenteCore.js` (agente compartilhado com o chat do app), `src/pages/AdminWhatsApp.jsx` (aba do admin), `whatsapp_agente.sql`.

## Fluxos
1. **Entrada:** UazAPI → `POST /api/whatsapp?s=<segredo>` → número → conta (`whatsapp_usuarios.phone`) → agente (canal `whatsapp`) → resposta via `enviarTexto`.
2. **Aviso de lançamento:** `saveTransaction` (src/lib/database.js) chama `notificarLancamentosWhatsapp(ids)` → `/api/whatsapp {acao:'notificar'}` → mensagem com pergunta de categoria; fica em `whatsapp_mensagens` com `[ref: lançamentos <ids>]` para o agente aplicar a categoria na resposta.
3. **Teste:** botão do admin → `{acao:'teste'}`.

## Dois formatos de API (documentação nova: https://orkesio.com/docs/)
O provedor migrou a documentação. O código fala os dois formatos; quem decide é o campo **ID da caixa de entrada (inbox)** em `config_whatsapp.inbox_id`:

| | Novo (com inbox_id) | Antigo (sem inbox_id) |
|---|---|---|
| Servidor | subdomínio da conta, ex. `https://equipe.orkesio.dev` | servidor UazAPI |
| Cabeçalhos | `token` + `inboxid` | `token` |
| Enviar texto | `POST /messages {to,type:'text',text}` | `POST /send/text {number,text}` |
| QR Code | `POST /inbox/connect` → `qr_code`, `pair_code` (se enviar `phone`) | `POST /instance/connect` → `instance.qrcode` |
| Status | `GET /inbox/status` (`status`: connected/connecting/disconnected/hibernated) | `GET /instance/status` |
| Desconectar | `POST /inbox/disconnect` | `POST /instance/disconnect` |
| Webhook | `POST /webhooks {url,events:['message.received'],exclude:['sent_by_api']}` | `POST /webhook {enabled,url,events:['messages'],excludeMessages:['wasSentByApi']}` |
| Mídia | `POST /messages/media {message_id}` | `POST /message/download {id}` |
| Mensagem recebida | envelope `{type:'message.received',data:{message:{id,chat_id,author.phone,direction,type,text,mime_type}}}` | `{EventType,message:{chatid,sender_pn,fromMe,wasSentByApi,...}}` |

Pontos de ajuste: `cabecalhos()`, `urlDeEnvio()`, `enviarTexto()`, `rotasUazapi()`, `corpoWebhook()`, `lerInstancia()`, `extrairMensagem()` em `src/lib/whatsappCore.js`. O log `[whatsapp] entrada` mostra os campos recebidos (sem conteúdo).

## Conexão por QR Code (admin)
Seção "2. Conectar o WhatsApp (QR Code)" em `AdminWhatsApp.jsx`: ações `qr_conectar`, `qr_status`, `qr_desconectar` e `registrar_webhook` de `api/whatsapp.js` (só administrador). O QR é válido ~60 s e renova a cada ~20 s; a tela confere o status a cada 3 s. Não chame `connect` de novo enquanto estiver "connecting".

## Variáveis
`SUPABASE_SERVICE_ROLE_KEY` obrigatória no servidor (Vercel + .env). URL de envio e token ficam em `config_whatsapp` (painel admin).
