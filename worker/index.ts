import cron from "node-cron";
import { db } from "../lib/db";
import { enqueue, ingest } from "../lib/pipeline";
import { getSettings, nicheFor } from "../lib/settings";
import { sendTelegram, sendWhatsApp } from "../lib/senders";
import { shopeeEnabled } from "./collectors/shopee";
import { prepareMlSession } from "./collectors/mercadolivre";
import { AmazonBlockedError, amazonEnabled, collectAmazon } from "./collectors/amazon";
import { alert, collectMl, collectShopeeAll, log, mlCollectHere } from "./collect";
import { processSearches } from "./search";
import { MIX_WINDOW, pickNext, SIMILAR_GAP } from "../lib/mix";
import { aiImagesEnabled, makePostImage } from "../lib/aiimage";
import { linkForGroup } from "../lib/track";
import { copyAiEnabled, isOldHeadline, refreshHeadline } from "../lib/copy";
import { resolveGeo } from "../lib/geo";
import { refreshWeights, weightFn } from "../lib/perf";
import { findDuplicates, type DedupeItem } from "../lib/dedupe";

const ML_PAUSE_MS = 6 * 60 * 60 * 1000;
let mlPausedUntil = 0;

/** Coleta: roda a cada 30 min */
async function collect() {
  const cfg = await getSettings();
  if (cfg.paused) return;
  const approved = await collectShopeeAll(cfg);

  if (mlCollectHere() && Date.now() < mlPausedUntil) {
    log(`ML em pausa até ${new Date(mlPausedUntil).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" })} (pediu captcha/login)`);
  } else if (mlCollectHere()) {
    // captcha/login: para de insistir por 6 h (insistir do mesmo IP arrisca bloquear a conta)
    const ml = await collectMl(cfg);
    if (ml.captcha) mlPausedUntil = Date.now() + ML_PAUSE_MS;
    approved.push(...ml.approved);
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
    // mistura: entre os primeiros da fila, pega o que for diferente dos últimos posts (outra categoria, outro tipo)
    const { data: head } = await db.from("queue_items").select("*, offers(*, products(*))")
      .eq("queue_id", q.id).order("created_at").limit(MIX_WINDOW);
    if (!head?.length) continue;
    const { data: last } = await db.from("sends").select("offers(products(title,category,marketplace))")
      .eq("status", "ok").order("sent_at", { ascending: false }).limit(SIMILAR_GAP);
    type P = { title: string; category: string | null; marketplace: string };
    const recent = (last || []).map((r, i) => {
      const p = (r as unknown as { offers: { products: P } | null }).offers?.products;
      return { id: String(i), title: p?.title ?? "", category: p?.category, marketplace: p?.marketplace };
    });
    // pesos da rotina de desempenho: o que o grupo mais clica ganha a vez mais vezes (mesmo ritmo de envio)
    const weight = await weightFn();
    const choice = pickNext(head.map((h) => ({ id: h.id, title: h.offers?.products?.title ?? "", category: h.offers?.products?.category,
      marketplace: h.offers?.products?.marketplace, price: h.offers?.price })), recent, weight);
    const item = head.find((h) => h.id === choice?.id) ?? head[0];

    // Reserva a vez da fila ANTES de enviar: só passa quem trocar o next_send_at que leu.
    // Evita envio duplo quando duas cópias do robô rodam juntas (troca de versão no Render).
    const wait = q.min_interval_sec + Math.random() * (q.max_interval_sec - q.min_interval_sec);
    const { data: claimed } = await db.from("queues")
      .update({ last_sent_at: now.toISOString(), next_send_at: new Date(Date.now() + wait * 1000).toISOString() })
      .eq("id", q.id).eq("next_send_at", q.next_send_at).select("id");
    if (!claimed?.length) continue; // outra cópia já pegou esta vez

    const offer = item.offers; const product = offer.products;
    const photo = offer.ai_image_url || product.image_url; // foto da IA se já estiver pronta
    for (const qg of q.queue_groups) {
      const g = qg.groups; if (!g?.active) continue;
      // segunda trava: esta oferta já foi enviada para este grupo? então não repete
      const { count: already } = await db.from("sends").select("id", { count: "exact", head: true })
        .eq("offer_id", offer.id).eq("group_id", g.id).eq("status", "ok");
      if (already) continue;
      try {
        const text = linkForGroup(offer.post_text, g.num); // link com o número do grupo: sabe de onde veio o clique
        let waId: string | undefined;
        if (g.channel === "whatsapp") waId = await sendWhatsApp(g.external_id, text, photo);
        else await sendTelegram(g.external_id, text, photo);
        await db.from("sends").insert({ offer_id: offer.id, group_id: g.id, wa_msg_id: waId ?? null });
      } catch (e) {
        await db.from("sends").insert({ offer_id: offer.id, group_id: g.id, status: "error", error: (e as Error).message });
        await alert(`Falha ao enviar para ${g.name}: ${(e as Error).message}`, "error");
      }
      await new Promise((r) => setTimeout(r, 4000 + Math.random() * 8000)); // espaço entre grupos
    }

    await db.from("queue_items").delete().eq("id", item.id);
    await db.from("offers").update({ status: "sent" }).eq("id", offer.id);
    await db.from("products").update({ last_posted_at: now.toISOString() }).eq("id", product.id);
  }
}

/** Campanhas aprovadas no painel: envia na hora marcada para todos os grupos ativos que recebem ofertas */
async function sendCampaigns() {
  if ((await getSettings()).paused) return;
  const { data: due } = await db.from("campaigns").select("*").eq("status", "approved")
    .lte("send_at", new Date().toISOString()).order("send_at").limit(3);
  for (const c of due || []) {
    // reserva (evita envio duplo se duas cópias do robô rodarem juntas)
    const { data: claimed } = await db.from("campaigns").update({ status: "sending" })
      .eq("id", c.id).eq("status", "approved").select("id");
    if (!claimed?.length) continue;
    // mesmos grupos que recebem ofertas: ativos e ligados a uma fila ativa
    const { data: qs } = await db.from("queues").select("queue_groups(groups(*))").eq("active", true);
    type G = { id: string; channel: string; external_id: string; name: string; active: boolean };
    const groups = new Map<string, G>();
    for (const q of qs || []) for (const qg of (q.queue_groups || []) as unknown as { groups: G | null }[]) if (qg.groups?.active) groups.set(qg.groups.id, qg.groups);
    const errors: string[] = [];
    for (const g of groups.values()) {
      try {
        if (g.channel === "whatsapp") await sendWhatsApp(g.external_id, c.body, c.image_url || undefined);
        else await sendTelegram(g.external_id, c.body, c.image_url || undefined);
      } catch (e) { errors.push(`${g.name}: ${(e as Error).message}`); }
      await new Promise((r) => setTimeout(r, 4000 + Math.random() * 8000));
    }
    await db.from("campaigns").update({
      status: errors.length && errors.length === groups.size ? "error" : "sent",
      error: errors.join(" | ") || (groups.size ? null : "nenhum grupo ativo"), sent_at: new Date().toISOString(),
    }).eq("id", c.id);
    if (errors.length) await alert(`Campanha "${c.title}" com falha: ${errors.join(" | ")}`, "error");
  }
}

/**
 * Fotos com IA: prepara antes da hora de enviar, para o envio não esperar.
 * Pega os primeiros da fila (a janela onde o envio escolhe) que ainda não têm foto; até 3 por rodada.
 */
async function prepImages() {
  if (!aiImagesEnabled() || (await getSettings()).paused) return;
  // só a janela de onde o envio escolhe: não gasta com produto que ainda vai demorar (ou nunca sair)
  const { data } = await db.from("queue_items").select("offers(id, ai_image_status, products(title, image_url, category))")
    .order("created_at").limit(MIX_WINDOW);
  type O = { id: string; ai_image_status: string | null; products: { title: string; image_url: string | null; category: string | null } | null };
  const todo = ((data || []) as unknown as { offers: O | null }[]).filter((r) => r.offers && !r.offers.ai_image_status).slice(0, 3);
  for (const row of todo as { offers: O }[]) {
    const o = row.offers, p = o.products;
    if (!p?.image_url) { await db.from("offers").update({ ai_image_status: "skip" }).eq("id", o.id); continue; }
    try {
      const url = await makePostImage(o.id, p.image_url, p.title, p.category);
      await db.from("offers").update({ ai_image_url: url, ai_image_status: "ok" }).eq("id", o.id);
    } catch (e) {
      await db.from("offers").update({ ai_image_status: "error" }).eq("id", o.id);
      log("foto IA", (e as Error).message);
    }
  }
}

/** Chamada com IA nos próximos da fila que ainda estão no formato antigo (5 por vez, a cada 2 min) */
async function prepTexts() {
  if (!copyAiEnabled() || (await getSettings()).paused) return;
  const { data } = await db.from("queue_items").select("offers(id, post_text, ai_text_status, products(title))")
    .order("created_at").limit(MIX_WINDOW);
  type O = { id: string; post_text: string | null; ai_text_status: string | null; products: { title: string } | null };
  const todo = ((data || []) as unknown as { offers: O | null }[]).map((r) => r.offers)
    .filter((o): o is O => !!o && !o.ai_text_status).slice(0, 5);
  for (const o of todo) {
    if (!o.post_text || !o.products || !isOldHeadline(o.post_text)) { await db.from("offers").update({ ai_text_status: "skip" }).eq("id", o.id); continue; }
    const text = await refreshHeadline(o.post_text, o.products.title);
    await db.from("offers").update(text ? { post_text: text, ai_text_status: "ok" } : { ai_text_status: "error" }).eq("id", o.id);
  }
}

/**
 * Filtro de "mais do mesmo": na fila, produtos do mesmo tipo (6 parafusadeiras) viram 1, o que rende mais comissão.
 * Os outros saem da fila (como no botão "Tirar da fila"), com o motivo anotado. Amazon colada e post com horário ficam.
 */
async function dedupeQueue() {
  const cfg = await getSettings();
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("queue_items")
      .select("offer_id, scheduled_for, offers!inner(price, commission_rate, trust_score, trust_reasons, created_at, status, products(title, marketplace))")
      .eq("offers.status", "queued").range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  const byOffer = new Map<string, DedupeItem & { reasons: string[] }>();
  for (const r of rows) {
    const o = r.offers, p = o?.products;
    if (!p?.title) continue;
    const prev = byOffer.get(r.offer_id);
    byOffer.set(r.offer_id, {
      offerId: r.offer_id, title: p.title, marketplace: p.marketplace, price: Number(o.price),
      commissionRate: o.commission_rate == null ? null : Number(o.commission_rate), trust: o.trust_score, createdAt: o.created_at,
      locked: !!prev?.locked || p.marketplace === "amazon" || !!r.scheduled_for,
      reasons: Array.isArray(o.trust_reasons) ? o.trust_reasons : [],
    });
  }
  const dups = findDuplicates([...byOffer.values()], cfg.defaultCommissionPct / 100);
  for (const { loser, winner } of dups) {
    const reasons = [...(byOffer.get(loser.offerId)?.reasons ?? []), `parecido com outro da fila que rende mais comissão: ${winner.title.slice(0, 60)}`];
    await db.from("queue_items").delete().eq("offer_id", loser.offerId);
    await db.from("offers").update({ status: "rejected", trust_reasons: reasons }).eq("id", loser.offerId);
  }
  if (dups.length) log(`fila: ${dups.length} produtos parecidos saíram (ficou o de mais comissão)`);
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
every("* * * * *", "campanhas", sendCampaigns);
every("*/2 * * * *", "fotos", prepImages);
every("*/2 * * * *", "textos", prepTexts);
every("*/2 * * * *", "amazon", processManualLinks);
every("*/10 * * * *", "cidades", resolveGeo);
every("5,35 * * * *", "parecidos", dedupeQueue); // logo depois de cada coleta
every("15 4 * * *", "desempenho", refreshWeights); // rotina diária: recalcula o que mais converte
refreshWeights().catch((e) => log("desempenho", e));
// buscas da tela /busca: Shopee aqui (API); Mercado Livre no PC (npm run ml:buscas)
every("* * * * *", "buscas", async () => {
  if (shopeeEnabled()) await processSearches("shopee");
  if (mlCollectHere()) await processSearches("mercadolivre");
});

if (prepareMlSession()) log("sessão do ML copiada do Secret File");
// WhatsApp interno (Baileys) quando não há Evolution configurada
if (!process.env.EVOLUTION_URL) {
  const { startWhatsApp } = await import("../lib/whatsapp");
  startWhatsApp().catch((e) => log("whatsapp", e));
}
log(`worker no ar — coleta:${process.env.COLLECT !== "0"} shopee:${shopeeEnabled()} ml:${mlCollectHere()} amazon:${amazonEnabled()} fotosIA:${aiImagesEnabled()} textoIA:${copyAiEnabled()}`);
