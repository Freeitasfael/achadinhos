import cron from "node-cron";
import crypto from "node:crypto";
import { db, type RawOffer } from "../lib/db";
import { scoreOffer } from "../lib/trust";
import { buildPost } from "../lib/copy";
import { sendTelegram, sendWhatsApp } from "../lib/senders";
import { collectShopee, shopeeEnabled } from "./collectors/shopee";
import { CaptchaError, collectMercadoLivre, mlAffiliateLinks, mlEnabled } from "./collectors/mercadolivre";

const MIN_SCORE = Number(process.env.MIN_TRUST_SCORE || 70);
const KEYWORDS = (process.env.KEYWORDS || "").split(",").map((s) => s.trim()).filter(Boolean);
const REPOST_DAYS = 3;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const alert = (message: string, level = "warn") => db.from("alerts").insert({ message, level });

async function paused() {
  const { data } = await db.from("settings").select("paused").eq("id", 1).single();
  return !!data?.paused;
}

/** Salva produto, histórico, pontua e (se passar) cria oferta aprovada */
async function ingest(o: RawOffer) {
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

  // não repetir produto postado recentemente
  const recent = product.last_posted_at &&
    Date.now() - new Date(product.last_posted_at).getTime() < REPOST_DAYS * 864e5;

  const status = trust.blocked ? "blocked" : recent ? "rejected" : trust.score >= MIN_SCORE ? "approved" : "rejected";
  const { data: offer } = await db.from("offers").insert({
    product_id: product.id, price: o.price, list_price: o.listPrice,
    trust_score: trust.score, trust_reasons: trust.reasons, status,
  }).select().single();
  return status === "approved" ? { offer, product, raw: o } : null;
}

async function shortLink(offerId: string, target: string) {
  const code = crypto.randomBytes(4).toString("base64url");
  await db.from("short_links").insert({ code, offer_id: offerId, target_url: target });
  return process.env.PUBLIC_BASE_URL ? `${process.env.PUBLIC_BASE_URL}/r/${code}` : target;
}

async function enqueue(items: NonNullable<Awaited<ReturnType<typeof ingest>>>[]) {
  const { data: queues } = await db.from("queues").select("*").eq("active", true);
  for (const it of items) {
    const link = await shortLink(it.offer!.id, it.raw.affiliateUrl!);
    const text = await buildPost(it.raw, link);
    await db.from("offers").update({ post_text: text, status: "queued" }).eq("id", it.offer!.id);
    const targets = (queues || []).filter((q) => !q.niche || q.niche === it.raw.category);
    for (const q of targets) await db.from("queue_items").insert({ queue_id: q.id, offer_id: it.offer!.id });
  }
}

/** Coleta: roda a cada 30 min */
async function collect() {
  if (await paused()) return;
  const approved: NonNullable<Awaited<ReturnType<typeof ingest>>>[] = [];

  if (shopeeEnabled()) {
    for (const kw of KEYWORDS) {
      try {
        for (const o of await collectShopee(kw, 15)) {
          const r = await ingest(o); if (r) approved.push(r);
        }
      } catch (e) { log("shopee", kw, e); await alert(`Shopee falhou (${kw}): ${(e as Error).message}`); }
    }
  }

  if (mlEnabled()) {
    try {
      const mlOffers = await collectMercadoLivre(8);
      const passed = [];
      for (const o of mlOffers) { const r = await ingest(o); if (r) passed.push(r); }
      const links = await mlAffiliateLinks(passed.map((p) => p.raw.url));
      for (const p of passed) {
        const aff = links[p.raw.url];
        if (!aff) { await alert(`ML: não gerou link de afiliado para ${p.raw.title}`); continue; }
        p.raw.affiliateUrl = aff;
        await db.from("products").update({ affiliate_url: aff }).eq("id", p.product.id);
        approved.push(p);
      }
    } catch (e) {
      const msg = e instanceof CaptchaError
        ? "Mercado Livre pediu captcha/login. Robô ML pausado até você renovar a sessão (npm run ml:login)."
        : `Mercado Livre falhou: ${(e as Error).message}`;
      log(msg); await alert(msg, e instanceof CaptchaError ? "error" : "warn");
    }
  }

  await enqueue(approved.filter((a) => a.raw.affiliateUrl));
  log(`coleta: ${approved.length} ofertas aprovadas`);
}

/** Envio: roda a cada minuto, respeita intervalo aleatório e horário de cada fila */
async function dispatch() {
  if (await paused()) return;
  const now = new Date();
  const hhmm = now.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour12: false }).slice(0, 5);
  const { data: queues } = await db.from("queues").select("*, queue_groups(group_id, groups(*))")
    .eq("active", true).lte("next_send_at", now.toISOString());

  for (const q of queues || []) {
    if (hhmm < q.active_from.slice(0, 5) || hhmm > q.active_to.slice(0, 5)) continue;
    const { data: item } = await db.from("queue_items").select("*, offers(*, products(*))")
      .eq("queue_id", q.id).order("created_at").limit(1).maybeSingle();
    if (!item) continue;

    const offer = item.offers; const product = offer.products;
    for (const qg of q.queue_groups) {
      const g = qg.groups; if (!g?.active) continue;
      try {
        if (g.channel === "whatsapp") await sendWhatsApp(g.external_id, offer.post_text, product.image_url);
        else await sendTelegram(g.external_id, offer.post_text, product.image_url);
        await db.from("sends").insert({ offer_id: offer.id, group_id: g.id });
      } catch (e) {
        await db.from("sends").insert({ offer_id: offer.id, group_id: g.id, status: "error", error: (e as Error).message });
        await alert(`Falha ao enviar para ${g.name}: ${(e as Error).message}`, "error");
      }
      await new Promise((r) => setTimeout(r, 4000 + Math.random() * 8000)); // espaço entre grupos
    }

    await db.from("queue_items").delete().eq("id", item.id);
    await db.from("offers").update({ status: "sent" }).eq("id", offer.id);
    await db.from("products").update({ last_posted_at: now.toISOString() }).eq("id", product.id);
    const wait = q.min_interval_sec + Math.random() * (q.max_interval_sec - q.min_interval_sec);
    await db.from("queues").update({
      last_sent_at: now.toISOString(), next_send_at: new Date(Date.now() + wait * 1000).toISOString(),
    }).eq("id", q.id);
  }
}

let collecting = false, dispatching = false;
cron.schedule("*/30 * * * *", async () => {
  if (collecting) return; collecting = true;
  try { await collect(); } finally { collecting = false; }
});
cron.schedule("* * * * *", async () => {
  if (dispatching) return; dispatching = true;
  try { await dispatch(); } catch (e) { log("dispatch", e); } finally { dispatching = false; }
});

log(`worker no ar — shopee:${shopeeEnabled()} ml:${mlEnabled()}`);
collect().catch((e) => log("primeira coleta", e));
