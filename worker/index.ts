import cron from "node-cron";
import { db } from "../lib/db";
import { enqueue, ingest, type Ingested } from "../lib/pipeline";
import { getSettings, nicheFor } from "../lib/settings";
import { sendTelegram, sendWhatsApp } from "../lib/senders";
import { collectShopee, shopeeEnabled } from "./collectors/shopee";
import { CaptchaError, collectMercadoLivre, mlAffiliateLinks, mlEnabled, prepareMlSession } from "./collectors/mercadolivre";
import { AmazonBlockedError, amazonEnabled, collectAmazon } from "./collectors/amazon";

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const alert = (message: string, level = "warn") => db.from("alerts").insert({ message, level });

const ML_PAUSE_MS = 6 * 60 * 60 * 1000;
let mlPausedUntil = 0;

/** Coleta: roda a cada 30 min */
async function collect() {
  const cfg = await getSettings();
  if (cfg.paused) return;
  const approved: Ingested[] = [];

  if (shopeeEnabled()) {
    for (const [niche, kws] of Object.entries(cfg.nicheKeywords)) {
      for (const kw of kws) {
        try {
          for (const o of await collectShopee(kw, 15, niche)) {
            const r = await ingest(o, cfg.minScore); if (r?.status === "approved") approved.push(r);
          }
        } catch (e) { log("shopee", kw, e); await alert(`Shopee falhou (${kw}): ${(e as Error).message}`); }
      }
    }
  }

  if (mlEnabled() && Date.now() < mlPausedUntil) {
    log(`ML em pausa até ${new Date(mlPausedUntil).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" })} (pediu captcha/login)`);
  } else if (mlEnabled()) {
    try {
      const mlOffers = await collectMercadoLivre(8);
      const passed: Ingested[] = [];
      for (const o of mlOffers) {
        o.category ??= nicheFor(o.title, cfg.nicheKeywords);
        const r = await ingest(o, cfg.minScore); if (r?.status === "approved") passed.push(r);
      }
      const links = await mlAffiliateLinks(passed.map((p) => p.raw.url));
      for (const p of passed) {
        const aff = links[p.raw.url];
        if (!aff) { await alert(`ML: não gerou link de afiliado para ${p.raw.title}`); continue; }
        p.raw.affiliateUrl = aff;
        await db.from("products").update({ affiliate_url: aff }).eq("id", p.product.id);
        approved.push(p);
      }
    } catch (e) {
      // captcha/login: para de insistir por 6 h (insistir do mesmo IP arrisca bloquear a conta)
      if (e instanceof CaptchaError) mlPausedUntil = Date.now() + ML_PAUSE_MS;
      const msg = e instanceof CaptchaError
        ? `Mercado Livre pediu captcha/login (${(e as Error).message}). Robô ML pausado por 6 h.`
        : `Mercado Livre falhou: ${(e as Error).message}`;
      log(msg); await alert(msg, e instanceof CaptchaError ? "error" : "warn");
    }
  }

  await enqueue(approved);
  log(`coleta: ${approved.length} ofertas aprovadas`);
}

/** Links da Amazon colados no painel: 1 por vez, a cada 2 min */
async function processManualLinks() {
  const { data: item } = await db.from("manual_links").select("*")
    .eq("status", "pending").order("created_at").limit(1).maybeSingle();
  if (!item) return;
  const done = (fields: Record<string, unknown>) =>
    db.from("manual_links").update({ ...fields, processed_at: new Date().toISOString() }).eq("id", item.id);
  try {
    if (!amazonEnabled()) throw new Error("AMAZON_TAG não configurada no .env");
    const cfg = await getSettings();
    const o = await collectAmazon(item.url, item.niche || undefined);
    o.category ??= nicheFor(o.title, cfg.nicheKeywords);
    const r = await ingest(o, cfg.minScore);
    if (!r) throw new Error("falha ao salvar no banco");
    await enqueue([r]);
    await done({ status: "done", offer_id: r.offer.id, error: null });
    log(`amazon: ${o.title} → ${r.status} (${r.trust.score})`);
  } catch (e) {
    // captcha: deixa pendente para tentar de novo depois
    if (e instanceof AmazonBlockedError) { log("amazon", e.message); return; }
    await done({ status: "error", error: (e as Error).message });
  }
}

/** Envio: roda a cada minuto, respeita intervalo aleatório e horário de cada fila */
async function dispatch() {
  if ((await getSettings()).paused) return;
  const now = new Date();
  const hhmm = now.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour12: false }).slice(0, 5);
  const { data: queues } = await db.from("queues").select("*, queue_groups(group_id, groups(*))")
    .eq("active", true).lte("next_send_at", now.toISOString());

  for (const q of queues || []) {
    if (hhmm < q.active_from.slice(0, 5) || hhmm > q.active_to.slice(0, 5)) continue;
    // fila sem grupo ativo não consome oferta (senão marcaria como enviada sem enviar)
    if (!q.queue_groups?.some((qg: { groups?: { active?: boolean } }) => qg.groups?.active)) continue;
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

/** Roda uma tarefa sem sobrepor a execução anterior */
function every(expr: string, name: string, fn: () => Promise<void>) {
  let running = false;
  cron.schedule(expr, async () => {
    if (running) return; running = true;
    try { await fn(); } catch (e) { log(name, e); } finally { running = false; }
  });
}

// COLLECT=0 desliga a coleta (útil para testar só o WhatsApp). Sem coleta ao ligar: o Render reinicia
// com frequência e cada reinício viraria uma visita extra ao ML.
if (process.env.COLLECT !== "0") every("*/30 * * * *", "collect", collect);
every("* * * * *", "dispatch", dispatch);
every("*/2 * * * *", "amazon", processManualLinks);

if (prepareMlSession()) log("sessão do ML copiada do Secret File");
// WhatsApp interno (Baileys) quando não há Evolution configurada
if (!process.env.EVOLUTION_URL) {
  const { startWhatsApp } = await import("../lib/whatsapp");
  startWhatsApp().catch((e) => log("whatsapp", e));
}
log(`worker no ar — coleta:${process.env.COLLECT !== "0"} shopee:${shopeeEnabled()} ml:${mlEnabled()} amazon:${amazonEnabled()}`);
