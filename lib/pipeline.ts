import crypto from "node:crypto";
import { filterReason, type OfferFilter } from "./offer-filter";
import { cleanSeasonalTitle } from "./season";
import { db, type RawOffer } from "./db";
import { scoreOffer, type TrustResult } from "./trust";
import { buildPost } from "./copy";
import { repostBlockReason } from "./repost";
import { fold, redact } from "./text";

/** Fluxo comum a todos os marketplaces: salvar → antigolpe → link curto → texto → filas */

export interface Ingested {
  offer: { id: string };
  product: { id: string };
  raw: RawOffer;
  status: string;
  trust: TrustResult;
}

/** Salva produto e histórico, pontua e grava a oferta. Devolve sempre o resultado (aprovada ou não). */
/** `filter`: filtro do usuário (só na coleta automática; o que você escolhe na mão não passa por ele) */
export async function ingest(o: RawOffer, minScore: number, filter?: OfferFilter): Promise<Ingested | null> {
  const { data: seller } = await db.from("sellers").upsert({
    marketplace: o.marketplace, external_id: o.seller.externalId, name: o.seller.name,
    rating: o.seller.rating, sales_count: o.seller.sales, is_official: !!o.seller.isOfficial,
  }, { onConflict: "marketplace,external_id" }).select().single();

  const { data: product } = await db.from("products").upsert({
    marketplace: o.marketplace, external_id: o.externalId, seller_id: seller?.id, title: o.title,
    image_url: o.imageUrl, original_url: o.url, affiliate_url: o.affiliateUrl, category: o.category,
  }, { onConflict: "marketplace,external_id" }).select().single();
  if (!product) return null;

  const { data: hist } = await db.from("price_history").select("price")
    .eq("product_id", product.id).order("captured_at", { ascending: false }).limit(30);
  await db.from("price_history").insert({ product_id: product.id, price: o.price, list_price: o.listPrice });

  const { data: terms } = await db.from("blocked_terms").select("term");
  const trust = scoreOffer({
    offer: o, blockedTerms: (terms || []).map((t) => t.term),
    sellerBlacklisted: !!seller?.blacklisted, priceHistory: (hist || []).map((h) => Number(h.price)),
  });

  // não repetir: só volta se o preço se manteve ou caiu (ver lib/repost.ts)
  const [{ data: lastSent }, { count: queued }] = await Promise.all([
    db.from("offers").select("price").eq("product_id", product.id).eq("status", "sent")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("offers").select("id", { count: "exact", head: true }).eq("product_id", product.id).eq("status", "queued"),
  ]);
  const repeat = repostBlockReason({
    price: o.price, lastPostedPrice: lastSent ? Number(lastSent.price) : null,
    lastPostedAt: product.last_posted_at, alreadyQueued: (queued ?? 0) > 0,
  });
  if (repeat) trust.reasons.push(repeat);

  const byFilter = !trust.blocked && !repeat && filter
    ? filterReason({ price: o.price, listPrice: o.listPrice, marketplace: o.marketplace, freeShipping: o.freeShipping }, filter) : null;
  if (byFilter) trust.reasons.push(byFilter);
  const status = trust.blocked ? "blocked" : repeat || byFilter ? "rejected" : trust.score >= minScore ? "approved" : "rejected";
  const { data: offer } = await db.from("offers").insert({
    product_id: product.id, price: o.price, list_price: o.listPrice,
    trust_score: trust.score, trust_reasons: trust.reasons, status,
    ...(o.commissionRate ? { commission_rate: o.commissionRate } : {}),
    ...(o.freeShipping != null ? { free_shipping: o.freeShipping } : {}),
  }).select().single();
  if (!offer) return null;
  return { offer, product, raw: o, status, trust };
}

const STOP = new Set(["de","da","do","das","dos","com","para","pra","sem","em","e","a","o","as","os","kit","cor","novo","nova","original","x","p","c"]);

/** "Tenda Gazebo Sanfonada Articulada 3x3m" → "tenda-gazebo-sanfonada" (até 3 palavras, até 28 letras) */
export function linkSlug(title: string): string {
  const words = fold(title)
    .replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
  let out = "";
  for (const w of words.slice(0, 3)) { const next = out ? `${out}-${w}` : w; if (next.length > 28) break; out = next; }
  return out || "oferta";
}

/** Link curto com o nome do produto: /r/tenda-gazebo-sanfonada-k7 (2 letras no fim para não repetir) */
export async function shortLink(offerId: string | null, target: string, title = "") {
  let code = "";
  for (let i = 0; i < 5; i++) {
    code = `${linkSlug(title)}-${crypto.randomBytes(2).toString("hex").slice(0, i < 3 ? 2 : 4)}`;
    const { error } = await db.from("short_links").insert({ code, offer_id: offerId, target_url: target });
    if (!error) break;
    if (i === 4) throw error;
  }
  // No Render, RENDER_EXTERNAL_URL já traz a URL real do serviço (ex.: https://achadinhos-xxxx.onrender.com)
  const base = process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL;
  return base ? `${base.replace(/\/$/, "")}/r/${code}` : target;
}

/**
 * Gera texto e coloca nas filas do nicho (fila sem nicho recebe tudo).
 * decorate: ajusta o texto (ex.: aviso de oferta Prime) ANTES de a oferta entrar na fila,
 * para o envio nunca pegar o post sem ele.
 */
export async function enqueue(items: Ingested[], decorate?: (text: string, it: Ingested) => string) {
  const { data: queues } = await db.from("queues").select("*").eq("active", true);
  for (const it of items) {
    if (it.status !== "approved" || !it.raw.affiliateUrl) continue;
    // título sem datas fora de época ("Presente Dia dos Pais" em dezembro)
    const raw = { ...it.raw, title: cleanSeasonalTitle(it.raw.title) };
    const link = await shortLink(it.offer.id, raw.affiliateUrl!, raw.title);
    const built = await buildPost(raw, link);
    // aviso obrigatório (Prime) que falhou: a oferta fica "rejected" com o motivo (não fica "approved" sem fila)
    const reject = async (why: string) => {
      const msg = redact(why).slice(0, 200);
      await db.from("offers").update({ status: "rejected", trust_reasons: [...it.trust.reasons, `aviso obrigatório falhou: ${msg}`] })
        .eq("id", it.offer.id);
      throw new Error(`aviso obrigatório falhou: ${msg}`);
    };
    let text = built;
    if (decorate) {
      try { text = decorate(built, it); } catch (e) { await reject((e as Error).message || String(e)); }
    }
    const { error } = await db.from("offers").update({ post_text: text, status: "queued" }).eq("id", it.offer.id);
    // texto com aviso obrigatório (Prime) que não foi gravado: não põe na fila
    if (error && decorate) await reject(`banco: ${error.message}`);
    const targets = (queues || []).filter((q) => !q.niche || q.niche === it.raw.category);
    for (const q of targets) await db.from("queue_items").insert({ queue_id: q.id, offer_id: it.offer.id });
  }
}
