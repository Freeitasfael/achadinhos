import cron from "node-cron";
import { db } from "../lib/db";
import { enqueue, ingest, shortLink } from "../lib/pipeline";
import { getSettings, nicheFor } from "../lib/settings";
import { replyWhatsApp, sendTelegram, sendWhatsApp, sendWhatsAppPoll } from "../lib/senders";
import { answerRequests } from "../lib/requests";
import { radarCopyRender, radarCoupons } from "./radar";
import { applyKeysToEnv } from "../lib/keys";
import { redact } from "../lib/text";
import { refreshInstagram } from "../lib/instagram";
import { dailyCouponPosts, saveAutoCoupons } from "../lib/coupons-auto";
import { autoWeeklyPlan, makeCampaignImages, runPendingPlans } from "../lib/campaign-plan";
import { shopeeCampaigns, shopeeEnabled } from "./collectors/shopee";
import { prepareMlSession } from "./collectors/mercadolivre";
import { AmazonBlockedError, amazonEnabled, collectAmazon } from "./collectors/amazon";
import { addPrimeToPost } from "../lib/amazon-deals";
import { alert, collectMl, collectShopeeAll, log, mlCollectHere } from "./collect";
import { processSearches } from "./search";
import { pickNext, SIMILAR_GAP, themedWindow, type MixItem } from "../lib/mix";
import { dayTheme, inTheme } from "../lib/day-theme";
import { aiImagesEnabled, aiImagesToday, aiPhotoReason, dailyMax, makePostImage, type PhotoCtx } from "../lib/aiimage";
import { isPeak } from "../lib/peak";
import { linkForGroup } from "../lib/track";
import { copyAiEnabled, isOldHeadline, refreshHeadline } from "../lib/copy";
import { resolveGeo } from "../lib/geo";
import { refreshWeights } from "../lib/perf";
import { pruneOldQueue, rankedQueue } from "../lib/ranking";
import { sendPollResults, sendWeeklyPoll } from "../lib/poll";
import { achadoDue, achadoHeader, claimAchado, discountOf, lowestSeen, MIN_DISCOUNT, spHour } from "../lib/achado";
import { dedupeQueue } from "../lib/dedupe-queue";
import { cheaperElsewhere } from "./price-compare";
import { getBridge } from "../lib/wa-bridge";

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
  // os colados no painel passam na frente dos automáticos (ofertas do dia).
  // ATENÇÃO: isso depende da ordem alfabética ('painel' > 'auto' em ordem decrescente);
  // se criar outra origem (source), confira se a ordem continua certa.
  const { data: item } = await db.from("manual_links").select("*")
    .eq("status", "pending").order("source", { ascending: false }).order("created_at").limit(1).maybeSingle();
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
    // oferta Prime (lida nas ofertas do dia): o post avisa e traz o teste grátis do Prime com a etiqueta do Rafael.
    // O aviso entra no texto antes de a oferta ir para a fila. Se o preço do card (de assinante) for menor que o
    // da página (lida sem conta Prime), o aviso diz quanto o assinante paga. O antigolpe e o histórico usam só
    // o preço da página. O preço do card só aparece se bater com a página e o card for recente (primeMemberPrice).
    const num = (v: unknown) => (v == null ? null : Number(v));
    await enqueue([r], item.prime
      ? (text) => addPrimeToPost(text, process.env.AMAZON_TAG ?? "", {
        dealPrice: num(item.deal_price), dealListPrice: num(item.deal_list_price),
        pagePrice: o.price, pageListPrice: o.listPrice, createdAt: item.created_at,
      })
      : undefined);
    // oferta da Amazon escolhida a dedo: vai para o topo da fila (pedido de 12/12/2026);
    // as automáticas (ofertas do dia, source 'auto') entram na fila normal
    if ((item.source ?? "painel") === "painel") {
      const { data: top } = await db.from("queue_items").select("pin").not("pin", "is", null).order("pin").limit(1);
      await db.from("queue_items").update({ pin: (top?.[0]?.pin ?? 0) - 1 }).eq("offer_id", r.offer.id);
    }
    await done({ status: "done", offer_id: r.offer.id, error: null });
    log(`amazon: ${o.title} → ${r.status} (${r.trust.score})`);
  } catch (e) {
    // captcha: deixa pendente para tentar de novo depois
    if (e instanceof AmazonBlockedError) { log("amazon", e.message); return; }
    await done({ status: "error", error: (e as Error).message });
  }
}

/** Mesmo aviso no painel no máximo 1 vez a cada 30 min (o envio roda a cada minuto) */
const lastAlertAt = new Map<string, number>();
async function alertOnce(key: string, message: string, level = "error") {
  if (Date.now() - (lastAlertAt.get(key) ?? 0) < 30 * 60_000) return;
  lastAlertAt.set(key, Date.now());
  await alert(message, level).then(() => {}, () => {});
}

let waDownSince: number | null = null;
/** WhatsApp interno conectado? (com Evolution não dá para saber daqui: considera que sim) */
function whatsappReady(): boolean {
  if (process.env.EVOLUTION_URL) return true;
  return getBridge()?.status().state === "open";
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
    // WhatsApp desconectado: não gasta a vez nem o produto (antes a oferta saía da fila como "enviada" sem ir)
    const needsWa = q.queue_groups.some((qg: { groups?: { active?: boolean; channel?: string } }) => qg.groups?.active && qg.groups.channel === "whatsapp");
    if (needsWa && !whatsappReady()) {
      waDownSince ??= Date.now();
      // só avisa depois de 5 min fora (ao ligar, o WhatsApp leva alguns segundos para conectar)
      if (Date.now() - waDownSince > 5 * 60_000)
        await alertOnce("whatsapp-off", "Envio parado: o WhatsApp do robô não está conectado. Abra WhatsApp no painel e leia o QR de novo.");
      continue;
    }
    if (needsWa) waDownSince = null;
    // os melhores pela nota de "quanto rende" (comissão, cliques, desconto, novidade); a mistura escolhe entre eles
    // um que seja diferente dos últimos posts (outra categoria, outro tipo)
    const ranked = themedWindow(await rankedQueue(q.id, now)); // no máximo metade da janela do tema do dia
    if (!ranked.length) continue;
    const score = new Map(ranked.map((r) => [r.id, r.score]));
    const { data: rows } = await db.from("queue_items").select("*, offers(*, products(*))").in("id", ranked.map((r) => r.id));
    const head = ranked.map((r) => rows?.find((x) => x.id === r.id)).filter((x): x is NonNullable<typeof x> => !!x?.offers);
    if (!head.length) continue;
    const { data: last } = await db.from("sends").select("offers(products(title,category,marketplace))")
      .eq("status", "ok").order("sent_at", { ascending: false }).limit(SIMILAR_GAP);
    type P = { title: string; category: string | null; marketplace: string };
    const recent = (last || []).map((r, i) => {
      const p = (r as unknown as { offers: { products: P } | null }).offers?.products;
      return { id: String(i), title: p?.title ?? "", category: p?.category, marketplace: p?.marketplace };
    });
    const mixItem = (h: (typeof head)[number]) => ({ id: h.id, title: h.offers?.products?.title ?? "", category: h.offers?.products?.category,
      marketplace: h.offers?.products?.marketplace, price: h.offers?.price });
    // achado do dia: na hora de pico, a vez vai para o de melhor nota com bom desconto (sem sorteio)
    // furou a fila no painel: esse sai agora, sem sorteio (o achado do dia fica para a próxima vez da hora)
    const pinned = ranked[0].pin != null ? head.find((h) => h.id === ranked[0].id) : undefined;
    const achadoPool = !pinned && (await achadoDue(now))
      ? head.filter((h) => discountOf(Number(h.offers.price), h.offers.list_price) >= MIN_DISCOUNT) : [];
    // tema do dia: os do tema têm peso grande na nota (lib/ranking.ts) e alternam com os outros (lib/mix.ts), também no achado
    const theme = await dayTheme(now);
    const isTheme = (m: MixItem) => inTheme(theme.cat, m, theme.keywords);
    const achadoChoice = achadoPool.length ? pickNext(achadoPool.map(mixItem), recent, undefined, Math.random, isTheme) : undefined;
    // senão, sorteio entre os primeiros com peso = nota: quem rende mais sai mais vezes, sem ficar sempre igual
    const choice = achadoChoice ?? pickNext(head.map(mixItem), recent, (h) => score.get(h.id) ?? 1, Math.random, isTheme);
    let item = pinned ?? head.find((h) => h.id === choice?.id) ?? head[0];
    const strong = !!ranked.find((r) => r.id === item.id)?.strong; // vale também para o mais barato da outra loja (mesmo produto)
    // antes de postar: o mesmo produto está mais barato em outra loja? então vai o mais barato (worker/price-compare.ts)
    const checkedAt = item.offers.price_check?.at ? Date.parse(item.offers.price_check.at) : 0;
    if (Date.now() - checkedAt > 12 * 3600e3) {
      const swap = await cheaperElsewhere(item.offers).catch((e) => { log("comparar lojas", e); return null; });
      if (swap) {
        const { data: rep } = await db.from("queue_items").select("*, offers(*, products(*))").eq("offer_id", swap).eq("queue_id", q.id).maybeSingle();
        if (!rep?.offers) continue; // tenta na próxima vez
        log(`mais barato em outra loja: ${item.offers.products.title.slice(0, 50)} → ${rep.offers.products.marketplace} ${rep.offers.price}`);
        item = rep;
      }
    }

    // Reserva a vez da fila ANTES de enviar: só passa quem trocar o next_send_at que leu.
    // Evita envio duplo quando duas cópias do robô rodam juntas (troca de versão no Render).
    const wait = q.min_interval_sec + Math.random() * (q.max_interval_sec - q.min_interval_sec);
    const nextAt = new Date(Date.now() + wait * 1000).toISOString();
    const { data: claimed } = await db.from("queues")
      .update({ last_sent_at: now.toISOString(), next_send_at: nextAt })
      .eq("id", q.id).eq("next_send_at", q.next_send_at).select("id");
    if (!claimed?.length) continue; // outra cópia já pegou esta vez

    const offer = item.offers; const product = offer.products;
    const isAchado = !!achadoChoice && await claimAchado(now); // só 1 por dia, mesmo com 2 cópias do robô
    // foto com IA só do produto que vai sair, e só se o post rende mais (pico, tema, forte, achado confirmado), dentro do teto.
    // Feita DEPOIS de reservar a vez: a outra cópia do robô não pega esta vez, e a próxima já ficou para daqui a 3+ min.
    // Espera a geração terminar (a própria IA corta em 150 s): toda foto paga é usada. Falhou: foto da loja.
    const photoStart = Date.now();
    const aiPhoto = await aiPhotoForSend(offer, {
      peak: isPeak(spHour(now)), theme: isTheme(mixItem(item)), strong, achado: isAchado,
    }).catch((e) => { log("foto IA", redact((e as Error).message)); return null; });
    // a foto atrasou este post: o próximo também anda o mesmo tempo (o intervalo mínimo entre posts não encolhe)
    const photoMs = Date.now() - photoStart;
    if (photoMs > 5000) await db.from("queues").update({ next_send_at: new Date(Date.parse(nextAt) + photoMs).toISOString() })
      .eq("id", q.id).eq("next_send_at", nextAt);
    const photo = aiPhoto || offer.ai_image_url || product.image_url; // foto da IA se ficou pronta; senão a da loja
    const header = isAchado ? achadoHeader(await lowestSeen(product.id, Number(offer.price))) : "";
    if (isAchado) log(`achado do dia: ${product.title.slice(0, 60)}`);
    let ok = 0, failed = 0;
    for (const qg of q.queue_groups) {
      const g = qg.groups; if (!g?.active) continue;
      // segunda trava: esta oferta já foi enviada para este grupo? então não repete
      const { count: already } = await db.from("sends").select("id", { count: "exact", head: true })
        .eq("offer_id", offer.id).eq("group_id", g.id).eq("status", "ok");
      if (already) continue;
      try {
        const text = header + linkForGroup(offer.post_text, g.num); // link com o número do grupo: sabe de onde veio o clique
        let waId: string | undefined;
        if (g.channel === "whatsapp") waId = await sendWhatsApp(g.external_id, text, photo);
        else await sendTelegram(g.external_id, text, photo);
        await db.from("sends").insert({ offer_id: offer.id, group_id: g.id, wa_msg_id: waId ?? null, ...(isAchado ? { highlight: true } : {}) });
        ok++;
      } catch (e) {
        failed++;
        await db.from("sends").insert({ offer_id: offer.id, group_id: g.id, status: "error", error: (e as Error).message });
        await alert(`Falha ao enviar para ${g.name}: ${(e as Error).message}`, "error");
      }
      await new Promise((r) => setTimeout(r, 4000 + Math.random() * 8000)); // espaço entre grupos
    }

    // falhou em todos os grupos: o produto continua na fila para a próxima vez (não marca como enviado)
    // depois de 3 rodadas com erro, sai da fila (para um produto com problema não voltar para sempre)
    if (!ok && failed) {
      const { count: errors } = await db.from("sends").select("id", { count: "exact", head: true }).eq("offer_id", offer.id).eq("status", "error");
      const tries = Math.floor((errors ?? 0) / failed); // cada rodada grava 1 erro por grupo: conta rodadas, não grupos
      if (tries < 3) { log(`envio falhou em todos os grupos da fila ${q.name}; ${product.title.slice(0, 60)} continua na fila`); continue; }
      await db.from("queue_items").delete().eq("id", item.id);
      await db.from("offers").update({ status: "rejected" }).eq("id", offer.id);
      continue;
    }
    await db.from("queue_items").delete().eq("id", item.id);
    await db.from("offers").update({ status: "sent" }).eq("id", offer.id);
    await db.from("products").update({ last_posted_at: now.toISOString() }).eq("id", product.id);
  }
}

/** Campanhas aprovadas no painel: envia na hora marcada para todos os grupos ativos que recebem ofertas */
async function sendCampaigns() {
  if ((await getSettings()).paused) return;
  // imagem ainda sendo gerada: espera (até ela ficar pronta ou falhar)
  const { data: due } = await db.from("campaigns").select("*").eq("status", "approved")
    .lte("send_at", new Date().toISOString()).or("image_status.is.null,image_status.neq.pending").order("send_at").limit(3);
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

/** Os produtos de onde o envio vai escolher (para a IA preparar o texto só deles) */
let topCache: { at: number; ids: string[] } | null = null;
async function topQueueIds(): Promise<string[]> {
  if (!topCache || Date.now() - topCache.at > 2 * 60_000) {
    topCache = { at: Date.now(), ids: themedWindow(await rankedQueue()).map((r) => r.id) };
  }
  return topCache.ids;
}

/**
 * Foto com IA na hora do envio (economia, 18/12/2026). Antes, 3 fotos a cada 2 min para a janela da fila: metade
 * nunca saía. Agora: só o produto escolhido, só onde rende (lib/aiimage.ts aiPhotoReason), até o teto do dia.
 * Chamada depois da reserva da vez: espera a geração inteira (lib/ai.ts corta em 150 s), para não pagar foto que não sai.
 */
const aiJobs = new Map<string, Promise<string | null>>();
type PhotoOffer = { id: string; ai_image_url: string | null; ai_image_status: string | null;
  products: { title: string; image_url: string | null; category: string | null } };
async function aiPhotoForSend(o: PhotoOffer, ctx: PhotoCtx): Promise<string | null> {
  if (o.ai_image_url || o.ai_image_status || !aiImagesEnabled()) return null; // já tem, já falhou/pulou, ou IA desligada
  const p = o.products;
  if (!p?.image_url) return null;
  const why = aiPhotoReason(ctx);
  if (!why) return null;
  let job = aiJobs.get(o.id);
  if (!job) {
    const max = dailyMax();
    const done = (await aiImagesToday()) + aiJobs.size; // as que ainda estão sendo feitas também contam
    if (done >= max) { log(`foto IA: teto do dia (${max}) atingido; vai a foto da loja`); return null; }
    log(`foto IA (${why}): ${p.title.slice(0, 50)}`);
    job = makePostImage(o.id, p.image_url, p.title, p.category)
      .then(async (url) => { await db.from("offers").update({ ai_image_url: url, ai_image_status: "ok" }).eq("id", o.id); return url; })
      .catch(async (e) => {
        await db.from("offers").update({ ai_image_status: "error" }).eq("id", o.id);
        log("foto IA", redact((e as Error).message));
        return null;
      })
      .finally(() => aiJobs.delete(o.id));
    aiJobs.set(o.id, job);
  }
  const url = await job;
  if (!url) log("foto IA falhou: vai a foto da loja");
  return url;
}

/** Chamada com IA nos próximos da fila que ainda estão no formato antigo (5 por vez, a cada 2 min) */
async function prepTexts() {
  if (!copyAiEnabled() || (await getSettings()).paused) return;
  const { data } = await db.from("queue_items").select("offers(id, post_text, ai_text_status, products(title))")
    .in("id", await topQueueIds());
  type O = { id: string; post_text: string | null; ai_text_status: string | null; products: { title: string } | null };
  const todo = ((data || []) as unknown as { offers: O | null }[]).map((r) => r.offers)
    .filter((o): o is O => !!o && !o.ai_text_status).slice(0, 5);
  for (const o of todo) {
    if (!o.post_text || !o.products || !isOldHeadline(o.post_text)) { await db.from("offers").update({ ai_text_status: "skip" }).eq("id", o.id); continue; }
    const text = await refreshHeadline(o.post_text, o.products.title);
    await db.from("offers").update(text ? { post_text: text, ai_text_status: "ok" } : { ai_text_status: "error" }).eq("id", o.id);
  }
}

/** Filtro de "mais do mesmo": entre parecidos na fila, fica o que rende mais comissão (lib/dedupe-queue.ts) */
async function dedupe() {
  const n = await dedupeQueue((await getSettings()).defaultCommissionPct);
  if (n) log(`fila: ${n} produtos parecidos saíram (ficou o de mais comissão)`);
}

/** Enquete da semana: segunda manda, terça conta o resultado (só grupos de WhatsApp que recebem ofertas) */
async function weeklyPoll() {
  if ((await getSettings()).paused) return;
  const { data: qs } = await db.from("queues").select("queue_groups(groups(id, external_id, name, channel, active))").eq("active", true);
  type G = { id: string; external_id: string; name: string; channel: string; active: boolean };
  const groups = new Map<string, G>();
  for (const q of qs || []) for (const qg of (q.queue_groups || []) as unknown as { groups: G | null }[])
    if (qg.groups?.active && qg.groups.channel === "whatsapp") groups.set(qg.groups.id, qg.groups);
  const send = { poll: sendWhatsAppPoll, text: (jid: string, t: string) => sendWhatsApp(jid, t) };
  const polls = await sendWeeklyPoll([...groups.values()], send);
  if (polls) log(`enquete da semana enviada para ${polls} grupo(s)`);
  const results = await sendPollResults([...groups.values()], send);
  if (results) log(`resultado da enquete enviado para ${results} grupo(s)`);
}

/** Roda uma tarefa sem sobrepor a execução anterior */
function every(expr: string, name: string, fn: () => Promise<void>) {
  let running = false;
  cron.schedule(expr, async () => {
    if (running) return; running = true;
    try { await fn(); } catch (e) {
      const msg = redact(String((e as Error)?.message ?? e));
      log(name, msg);
      // envio e coleta quebrando a cada rodada só apareciam no registro do Render: agora avisam no painel
      if (name === "dispatch" || name === "collect") await alertOnce(`erro-${name}`, `${name === "dispatch" ? "Envio" : "Coleta"} com erro: ${msg}`);
    } finally { running = false; }
  });
}

// COLLECT=0 desliga a coleta (útil para testar só o WhatsApp). Sem coleta ao ligar: o Render reinicia
// com frequência e cada reinício viraria uma visita extra ao ML.
if (process.env.COLLECT !== "0") every("*/30 * * * *", "collect", collect);
every("* * * * *", "dispatch", dispatch);
every("* * * * *", "campanhas", sendCampaigns);
every("*/2 * * * *", "textos", prepTexts);
every("*/2 * * * *", "amazon", processManualLinks);
every("*/10 * * * *", "cidades", resolveGeo);
every("5,35 * * * *", "parecidos", dedupe); // logo depois de cada coleta
every("*/5 * * * *", "enquete", weeklyPoll);
// campanhas com IA: monta os rascunhos pedidos no painel, gera as imagens e o planejamento automático de domingo
every("* * * * *", "campanhas IA", runPendingPlans);
every("*/2 * * * *", "imagens das campanhas", makeCampaignImages);
// cupons: campanhas oficiais da Shopee a cada 6 h; posts de cupons 1 vez por dia (Shopee → ML → Amazon)
async function shopeeCoupons() {
  if (!shopeeEnabled()) return;
  const list = await shopeeCampaigns().catch(async (e) => { await alert(`Cupons da Shopee: ${(e as Error).message}`, "warn"); throw e; });
  const n = await saveAutoCoupons("shopee", list.map((c) => ({
    ext_id: c.originalLink || c.offerName, title: c.offerName, link: c.offerLink, image_url: c.imageUrl,
    valid_until: c.periodEndTime ? new Date(c.periodEndTime * 1000).toISOString() : null,
  })));
  log(`cupons Shopee: ${n} campanhas`);
}
every("20 */6 * * *", "cupons Shopee", shopeeCoupons);
setTimeout(() => shopeeCoupons().catch((e) => log("cupons Shopee", e)), 60_000); // 1ª leitura logo depois de ligar
// chaves salvas no painel (Configurações → Integrações) valem para o robô todo
applyKeysToEnv().catch((e) => log("chaves do painel", e));
every("* * * * *", "chaves do painel", applyKeysToEnv);
// radar de concorrentes: posts marcados para copiar (Shopee e Amazon aqui; ML no PC)
every("*/2 * * * *", "radar", async () => {
  const c = await radarCoupons(); if (c) log(`radar: cupom colocado em ${c} post(s) da fila`);
  const n = await radarCopyRender(); if (n) log(`radar: ${n} post(s) copiado(s) para a fila`);
});
every("*/10 * * * *", "posts de cupons", async () => { const n = await dailyCouponPosts(); if (n) log(`cupons: ${n} post(s) montado(s)`); });
every("*/30 * * * *", "campanhas da semana", async () => { if (await autoWeeklyPlan()) log("campanhas da semana: rascunhos pedidos à IA"); });
// pedido no grupo ("procuro air fryer"): responde quando a busca nas lojas termina
every("* * * * *", "pedidos", async () => {
  const groupNum = new Map<string, number | null>();
  const n = await answerRequests(replyWhatsApp, async (target, title, groupId) => {
    if (!groupNum.has(groupId)) groupNum.set(groupId, (await db.from("groups").select("num").eq("id", groupId).single()).data?.num ?? null);
    return linkForGroup(await shortLink(null, target, title), groupNum.get(groupId));
  });
  if (n) log(`pedidos do grupo: ${n} respondido(s)`);
});
every("50 * * * *", "fila velha", async () => { const n = await pruneOldQueue(); if (n) log(`fila: ${n} produtos velhos saíram`); });
every("15 4 * * *", "desempenho", refreshWeights); // rotina diária: recalcula o que mais converte
// acesso do Instagram vale 60 dias: renova toda semana (confere a cada 6 h; sem conta conectada não chama a Meta)
every("40 */6 * * *", "instagram", async () => {
  const { renewed, lost } = await refreshInstagram();
  if (renewed) log(`instagram: acesso de ${renewed} conta(s) renovado`);
  if (lost) await alert("Instagram: o acesso venceu ou foi recusado. Abra Instagram no painel e conecte de novo.", "error");
});
refreshWeights().catch((e) => log("desempenho", e));
// buscas da tela /busca: Shopee aqui (API); Mercado Livre no PC (npm run ml:buscas)
every("* * * * *", "buscas", async () => {
  if (shopeeEnabled()) await processSearches("shopee");
  if (mlCollectHere()) await processSearches("mercadolivre");
});
// buscas da Amazon: no PC (npm run ml:buscas). No Render gratuito o navegador da busca travava o servidor.

if (prepareMlSession()) log("sessão do ML copiada do Secret File");
// WhatsApp interno (Baileys) quando não há Evolution configurada
if (!process.env.EVOLUTION_URL) {
  const { startWhatsApp } = await import("../lib/whatsapp");
  startWhatsApp().catch((e) => log("whatsapp", e));
}
log(`worker no ar — coleta:${process.env.COLLECT !== "0"} shopee:${shopeeEnabled()} ml:${mlCollectHere()} amazon:${amazonEnabled()} fotosIA:${aiImagesEnabled()} textoIA:${copyAiEnabled()}`);
