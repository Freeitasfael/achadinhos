/**
 * Radar de concorrentes: copia os posts marcados para a NOSSA fila, com o nosso link.
 * Shopee e Amazon rodam no Render (API da Shopee; Amazon só troca a etiqueta).
 * Mercado Livre roda no PC (o gerador de links de afiliado do ML só funciona lá), junto das buscas, até 3 por vez.
 */
import { enqueue, ingest, type Ingested } from "../lib/pipeline";
import { applyMode, claimPending, markPost, rawFromPost, resolveUrl, shopeeIds, type RadarPost } from "../lib/radar";
import { db } from "../lib/db";
import { shopeeEnabled, shopeeItem } from "./collectors/shopee";
import { amazonAffiliateUrl, amazonEnabled, resolveAsin } from "./collectors/amazon";
import { cleanMlUrl, mlAffiliateLinks, mlId, mlItemId } from "./collectors/mercadolivre";

/** Entra na fila (sem nota mínima: foi você que escolheu copiar; golpe e repetido continuam barrados) */
async function toQueue(p: RadarPost, r: Ingested | null) {
  if (!r) throw new Error("não deu para salvar o produto");
  if (r.status !== "approved") throw new Error(r.trust.reasons.slice(-1)[0] || "barrado pelo antigolpe");
  await enqueue([r]);
  await applyMode(p, r.offer.id);
  await markPost(p.id, { status: "copiado", offer_id: r.offer.id, error: null });
}

async function copyOne(p: RadarPost, mlLink?: string) {
  const link = p.links.find((l) => l.store === p.store) ?? p.links[0];
  if (p.store === "shopee") {
    if (!shopeeEnabled()) throw new Error("Shopee sem chave configurada");
    const ids = shopeeIds(await resolveUrl(link.url));
    if (!ids) throw new Error("não achei o produto no link da Shopee");
    const raw = await shopeeItem(ids.itemId, ids.shopId);
    if (!raw) throw new Error("a Shopee não devolveu esse produto (pode não ter comissão)");
    return toQueue(p, await ingest(raw, 0));
  }
  if (p.store === "amazon") {
    if (!amazonEnabled()) throw new Error("Amazon sem etiqueta configurada");
    const asin = await resolveAsin(link.url);
    const dp = `https://www.amazon.com.br/dp/${asin}`;
    if ((p.mode ?? "produto") === "produto") {
      // só o produto: vai pelo caminho normal dos links da Amazon (lê a página, antigolpe, nosso texto)
      await db.from("manual_links").insert({ url: dp });
      return markPost(p.id, { status: "copiado", error: null });
    }
    const raw = rawFromPost(p, "amazon", asin, dp, amazonAffiliateUrl(asin));
    if (!raw) throw new Error("o post não tem preço (R$) para copiar");
    return toQueue(p, await ingest(raw, 0));
  }
  // Mercado Livre (no PC)
  if (!mlLink) throw new Error("o gerador do ML não devolveu o nosso link");
  const url = cleanMlUrl(await resolveUrl(link.url));
  const raw = rawFromPost(p, "mercadolivre", mlItemId(url) ?? mlId(url) ?? url, url, mlLink);
  if (!raw) throw new Error("o post não tem preço (R$) para copiar");
  return toQueue(p, await ingest(raw, 0));
}

/** Render: Shopee e Amazon */
export async function radarCopyRender() {
  let n = 0;
  for (const p of await claimPending(["shopee", "amazon"], 3)) {
    try { await copyOne(p); n++; } catch (e) { await markPost(p.id, { status: "erro", error: (e as Error).message.slice(0, 200) }); }
  }
  return n;
}

/** PC: Mercado Livre (1 ida ao gerador de links para até 3 posts) */
export async function radarCopyMl() {
  const posts = await claimPending(["mercadolivre"], 3);
  if (!posts.length) return 0;
  const urls = new Map<string, string>();
  for (const p of posts) {
    const link = p.links.find((l) => l.store === "mercadolivre");
    if (link) urls.set(p.id, cleanMlUrl(await resolveUrl(link.url)));
  }
  const ours = await mlAffiliateLinks([...new Set(urls.values())]).catch(() => ({} as Record<string, string>));
  let n = 0;
  for (const p of posts) {
    try { await copyOne(p, ours[urls.get(p.id) ?? ""]); n++; } catch (e) { await markPost(p.id, { status: "erro", error: (e as Error).message.slice(0, 200) }); }
  }
  return n;
}
