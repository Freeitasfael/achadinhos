/**
 * Processo único (Render free / PC): painel Next + worker (coleta e envio) + WhatsApp (Baileys).
 *   npm run build && npm run serve
 * Para manter acordado no Render free, um monitor externo acessa /api/health a cada 5 min.
 */
import http from "node:http";
import next from "next";

const port = Number(process.env.PORT || 3000);
const app = next({ dev: false });
await app.prepare();
const handle = app.getRequestHandler();

http.createServer((req, res) => handle(req, res)).listen(port, () => {
  console.log(new Date().toISOString(), `painel no ar na porta ${port}`);
});

// Render free dorme após 15 min sem acesso. O próprio serviço se acessa pela URL pública a cada 10 min
// (reforço: monitor externo gratuito, como o UptimeRobot, acessando /api/health a cada 5 min).
const publicUrl = process.env.RENDER_EXTERNAL_URL;
if (publicUrl) {
  setInterval(() => { fetch(`${publicUrl}/api/health`).catch(() => {}); }, 10 * 60_000);
}

if (process.env.RUN_WORKER !== "0") {
  await import("./worker/index");
}
