/**
 * Radar de concorrentes: copia os posts marcados para a NOSSA fila, com o nosso link.
 * Shopee e Amazon rodam no Render (API da Shopee; Amazon só troca a etiqueta).
 * Mercado Livre roda no PC (o gerador de links de afiliado do ML só funciona lá), junto das buscas, até 3 por vez.
 */
import { enqueue, ingest, type Ingested } from "../lib/pipeline";
import { applyMode, claimPending, markPost, rawFromPost, resolveUrl, shopeeIds, type RadarPost } from "../lib/radar";
import { db } from "../lib/db";
import { cleanShopeeUrl, shopeeEnabled, shopeeItem, shopeeShortLink } from "./collectors/shopee";
import { radarCouponLines, type RadarCoupon } from "../lib/radar-coupons";
import { addCouponToPost } from "../lib/product-coupon";
import { spDay } from "../lib/achado";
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
  // link de perfil/vitrine do afiliado deles (meli.la → /social/...) não é produto: não gera link nosso para isso
  if (!mlItemId(url) && !mlId(url)) throw new Error("o link deles não abre um produto do ML (é a vitrine do afiliado)");
  const raw = rawFromPost(p, "mercadolivre", mlItemId(url) ?? mlId(url) ?? url, url, mlLink);
  if (!raw) throw new Error("o post não tem preço (R$) para copiar");
  return toQueue(p, await ingest(raw, 0));
}

/** Guarda o cupom visto (conta quantas vezes apareceu; vale até o fim do dia) */
async function saveRadarCoupon(store: string, ext: string, c: RadarCoupon, ourLink: string | null) {
  const until = new Date(`${spDay(new Date())}T23:59:59-03:00`).toISOString();
  const { data: old } = await db.from("coupons").select("id, seen_count").eq("store", store).eq("ext_id", ext).maybeSingle();
  if (old) {
    const { error } = await db.from("coupons").update({ seen_count: (old.seen_count ?? 1) + 1, seen_at: new Date().toISOString(), valid_until: until, status: "valid", ...(ourLink ? { link: ourLink } : {}) }).eq("id", old.id);
    if (error) throw new Error("salvar cupom: " + error.message);
    return;
  }
  const off = c.discount?.replace(/\s*OFF$/i, "") ?? null;
  const { error } = await db.from("coupons").insert({
    store, ext_id: ext, source: "radar", status: "valid", valid_until: until, seen_at: new Date().toISOString(), code: c.code ?? null, discount: off,
    title: c.code ? `Código ${c.code}${off ? ` (${off} OFF)` : ""}` : `Cupom ${off ? `de ${off} OFF ` : ""}para resgatar`,
    description: "visto num grupo de ofertas", link: ourLink,
  });
  if (error) throw new Error("salvar cupom: " + error.message);
}

/** Id do produto da loja a partir do link (Shopee: item; ML: item ou catálogo) */
async function productIds(store: string | null, url: string): Promise<string[]> {
  const real = await resolveUrl(url);
  if (store === "shopee") { const ids = shopeeIds(real); return ids ? [ids.itemId] : []; }
  if (store === "mercadolivre") { const u = cleanMlUrl(real); return [mlItemId(u), mlId(u)].filter((x): x is string => !!x); }
  return [];
}

/**
 * Render, a cada 2 min: cupons dos posts dos concorrentes.
 * Cupom de resgate da Shopee vira o NOSSO link (o deles nunca é usado). Se o produto do post já está na nossa fila,
 * o nosso post ganha a linha do cupom.
 */
export async function radarCoupons() {
  const { data } = await db.from("radar_posts").select("*").not("coupon", "is", null).eq("coupon_done", false).order("created_at").limit(10);
  let n = 0;
  for (const p of (data || []) as (RadarPost & { coupon: RadarCoupon })[]) {
    const c = { ...p.coupon };
    try {
      let key: string | null = null;
      if (c.kind === "ativar" && c.voucherUrl) {
        if (!shopeeEnabled()) continue; // tenta de novo quando a Shopee estiver ligada
        const real = await resolveUrl(c.voucherUrl);
        key = cleanShopeeUrl(real);
        c.ourVoucher = await shopeeShortLink(real, ["cupom"]);
      }
      const text = p.text ?? "";
      const store = c.kind === "ativar" ? "shopee" : p.store ?? (/mercado ?livre/i.test(text) ? "mercadolivre" : /shopee/i.test(text) ? "shopee" : null);
      const ext = c.kind === "codigo" ? `radar:${c.code}` : key ? `radar:${key}` : null;
      if (store && ext) await saveRadarCoupon(store, ext, c, c.ourVoucher ?? null);
      // mesmo produto na nossa fila: põe o cupom no nosso post
      const link = p.links?.find((l) => l.url !== c.voucherUrl);
      const ids = link ? await productIds(link.store, link.url).catch(() => []) : [];
      if (ids.length) {
        const { data: offers } = await db.from("offers").select("id, price, post_text, products!inner(marketplace, external_id)")
          .eq("status", "queued").eq("products.marketplace", link!.store).in("products.external_id", ids);
        for (const o of (offers || []) as { id: string; price: number; post_text: string | null }[]) {
          const lines = radarCouponLines(c, Number(o.price), c.ourVoucher);
          if (!o.post_text || !lines.length) continue;
          await db.from("offers").update({ post_text: addCouponToPost(o.post_text, lines) }).eq("id", o.id);
          n++;
        }
      }
      await db.from("radar_posts").update({ coupon: c, coupon_done: true }).eq("id", p.id);
    } catch (e) {
      await db.from("radar_posts").update({ coupon_done: true, error: ("cupom: " + (e as Error).message).slice(0, 200) }).eq("id", p.id);
    }
  }
  return n;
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
