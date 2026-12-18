/**
 * Página pública do grupo (sem login): serve de "site" para o cadastro de Associado da Amazon
 * e para quem quiser entrar no grupo. Mostra as últimas ofertas enviadas e o botão de entrar.
 */
import { db } from "@/lib/db";
import { baseUrl, groupInvite, saveGrupoEvento, visitOf } from "@/lib/grupo-visitas";
import { brl } from "@/lib/text";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const STORE: Record<string, string> = { mercadolivre: "Mercado Livre", shopee: "Shopee", amazon: "Amazon" };

export async function GET(req: Request) {
  const { origem, visitor, setCookie } = visitOf(req);
  const invite = await groupInvite();

  const { data: sent } = await db.from("offers")
    .select("id, price, list_price, post_text, products!inner(title, image_url, marketplace)")
    .eq("status", "sent").order("created_at", { ascending: false }).limit(60);
  const seen = new Set<string>();
  const items = ((sent || []) as unknown as { price: number; list_price: number | null; post_text: string | null; products: { title: string; image_url: string | null; marketplace: string } }[])
    .filter((o) => o.products.image_url && !seen.has(o.products.title) && seen.add(o.products.title))
    .slice(0, 12);

  const cards = items.map((o) => {
    const link = o.post_text?.match(/https?:\/\/\S+\/r\/[\w-]+/)?.[0];
    const off = o.list_price && o.list_price > o.price ? Math.round((1 - o.price / o.list_price) * 100) : 0;
    return `<a class="card" ${link ? `href="${esc(link)}" rel="sponsored nofollow noopener" target="_blank"` : ""}>
      <img src="${esc(o.products.image_url!)}" alt="" loading="lazy">
      <span class="loja">${STORE[o.products.marketplace] ?? ""}</span>
      <span class="t">${esc(o.products.title.slice(0, 90))}</span>
      <span class="p">${o.list_price && off >= 5 ? `<s>${brl(o.list_price)}</s> ` : ""}<b>${brl(o.price)}</b>${off >= 5 ? ` <em>-${off}%</em>` : ""}</span>
    </a>`;
  }).join("");

  const name = "PLIM — Grupo de Ofertas";
  const base = baseUrl(req);
  const ogTitle = "PLIM - Grupo de Ofertas";
  const ogDesc = "Grupo de WhatsApp com ofertas e cupons da Amazon, Mercado Livre e Shopee. Preço conferido contra falso desconto. Entrada grátis.";
  const entrar = `/grupo/entrar${origem === "direto" ? "" : `?origem=${origem}`}`;
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name}</title>
<meta name="description" content="Grupo de WhatsApp com as melhores ofertas e cupons da Amazon, Mercado Livre e Shopee, conferidas contra golpe e falso desconto.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="PLIM">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="${ogTitle}">
<meta property="og:description" content="${ogDesc}">
<meta property="og:url" content="${esc(base)}/grupo">
<meta property="og:image" content="${esc(base)}/grupo/og.png">
<meta property="og:image:secure_url" content="${esc(base)}/grupo/og.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="PLIM - Grupo de Ofertas no WhatsApp">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${ogTitle}">
<meta name="twitter:description" content="${ogDesc}">
<meta name="twitter:image" content="${esc(base)}/grupo/og.png">
<link rel="canonical" href="${esc(base)}/grupo">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#fafaf9;color:#1c1917;line-height:1.5}
.w{max-width:960px;margin:0 auto;padding:32px 20px}
h1{font-size:30px;margin:0 0 8px}h2{font-size:20px;margin:40px 0 12px}
.lead{font-size:17px;color:#44403c;max-width:640px}
.btn{display:inline-block;margin-top:16px;background:#16a34a;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px}
.pts{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:24px 0 0;padding:0;list-style:none}
.pts li{background:#fff;border:1px solid #e7e5e4;border-radius:12px;padding:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.card{display:flex;flex-direction:column;gap:6px;background:#fff;border:1px solid #e7e5e4;border-radius:12px;padding:12px;color:inherit;text-decoration:none}
.card img{width:100%;aspect-ratio:1;object-fit:contain;background:#fff}
.loja{font-size:12px;color:#78716c}.t{font-size:14px}.p b{font-size:16px}.p s{color:#a8a29e;font-size:13px}.p em{color:#16a34a;font-style:normal;font-weight:600}
footer{margin-top:48px;padding-top:16px;border-top:1px solid #e7e5e4;font-size:13px;color:#78716c}
</style></head><body><div class="w">
<h1>${name}</h1>
<p class="lead">Um grupo de WhatsApp com as melhores ofertas e cupons da <b>Amazon</b>, do <b>Mercado Livre</b> e da <b>Shopee</b>. Todo produto passa por uma checagem de histórico de preço e de vendedor antes de ser postado, para evitar golpe e falso desconto.</p>
${invite ? `<a class="btn" href="${esc(entrar)}" rel="nofollow">Entrar no grupo do WhatsApp</a>` : ""}
<ul class="pts">
<li><b>Preço conferido</b><br>Comparamos com o histórico para mostrar só desconto de verdade.</li>
<li><b>Cupons do dia</b><br>Os cupons que estão funcionando, com o passo a passo para aplicar.</li>
<li><b>Lojas oficiais</b><br>Os links levam direto para a página do produto na loja.</li>
</ul>
${cards ? `<h2>Últimas ofertas enviadas no grupo</h2><div class="grid">${cards}</div>` : ""}
<footer>
<p>Os links das ofertas são links de afiliado: quando você compra por eles, recebemos uma pequena comissão da loja, sem nenhum custo a mais para você. Os preços podem mudar a qualquer momento; confira o valor final na página da loja.</p>
<p>Como Associado da Amazon, ganhamos com compras qualificadas.</p>
</footer>
</div></body></html>`;
  saveGrupoEvento("visita", req, origem, visitor); // grava depois de responder
  const res = new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, max-age=300" } });
  if (setCookie) res.headers.append("Set-Cookie", setCookie);
  return res;
}
