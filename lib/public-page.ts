/** Página pública simples (privacidade, termos, exclusão de dados): HTML puro, sem o menu do painel */
import { getKey } from "./keys";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Como falar com o responsável: o e-mail escolhido no painel ou, sem ele, o administrador do grupo */
export async function contactHtml(): Promise<string> {
  const mail = await getKey("CONTACT_EMAIL").catch(() => undefined);
  return mail ? `pelo e-mail <a href="mailto:${esc(mail)}">${esc(mail)}</a>` : "falando com o administrador do grupo no WhatsApp";
}

export function publicPage(title: string, body: string, status = 200): Response {
  return new Response(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — PLIM</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#fafaf9;color:#1c1917;line-height:1.6}
.w{max-width:720px;margin:0 auto;padding:32px 20px 48px;overflow-wrap:anywhere}
h1{font-size:28px;line-height:1.2;margin:0 0 8px}h2{font-size:19px;margin:32px 0 8px}
p,ul{margin:0 0 12px}ul{padding-left:20px}li{margin-bottom:6px}a{color:#15803d}
.mut,footer{color:#57534e;font-size:14px}footer{margin-top:40px;padding-top:16px;border-top:1px solid #e7e5e4}
</style></head><body><main class="w">
<h1>${esc(title)}</h1>
${body}
<footer><a href="/grupo">Grupo de ofertas</a> · <a href="/privacidade">Privacidade</a> · <a href="/termos">Termos</a></footer>
</main></body></html>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
