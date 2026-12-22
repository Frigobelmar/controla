import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Em produção /api/agente e /api/whatsapp rodam como funções da Vercel (pasta api/).
// No `npm run dev` o Vite não executa a pasta api/, então este plugin serve as mesmas funções localmente.
function agenteDev() {
  return {
    name: 'agente-api-dev',
    configureServer(server) {
      for (const rota of ['agente', 'whatsapp']) {
        server.middlewares.use(`/api/${rota}`, async (req, res) => {
          const json = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
          try {
            let raw = '';
            for await (const chunk of req) raw += chunk;
            req.body = raw ? JSON.parse(raw) : {};
            req.query = Object.fromEntries(new URL(req.originalUrl || req.url, 'http://localhost').searchParams);
            res.status = (code) => { res.statusCode = code; return res; };
            res.json = (body) => json(res.statusCode || 200, body);
            const mod = await server.ssrLoadModule(`/api/${rota}.js`);
            await mod.default(req, res);
          } catch (err) {
            console.error(`[${rota}-dev]`, err);
            json(500, { error: 'Erro interno (dev).' });
          }
        });
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // expõe o .env (inclusive ANTHROPIC_API_KEY, sem prefixo VITE_) só ao processo do servidor de dev
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    plugins: [
      react(),
      tailwindcss(),
      agenteDev(),
    ],
    server: {
      proxy: {
        '/api/send-verification': {
          target: 'https://teste.berthia.com.br',
          changeOrigin: true,
          rewrite: () => '/webhook/controla_autenticacao%20',
          secure: true,
        },
      },
    },
  };
})
