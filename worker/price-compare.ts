/**
 * Antes de postar (pedido de 12/12/2026): o mesmo produto está mais barato em outra loja?
 * Procura no que o robô já tem na fila (ML, Shopee, Amazon) e, para post que não é da Shopee, na Shopee pela API
 * (sem risco de bloqueio). ML e Amazon não são buscados de novo: só o que já está no banco.
 * Se outra loja estiver 3%+ mais barata, a oferta dela (com o seu link, aprovada no antigolpe) vai no lugar.
 */
import { db } from "../lib/db";
import { enqueue, ingest } from "../lib/pipeline";
import { getSettings } from "../lib/settings";
import { isCheaper, sameItem, searchQuery } from "../lib/price-compare";
import { brl } from "../lib/text";
import { collectShopee, shopeeEnabled } from "./collectors/shopee";

const STORE: Record<string, string> = { mercadolivre: "Mercado Livre", shopee: "Shopee", amazon: "Amazon" };

type Ours = { id: string; price: number; trust_reasons?: unknown; products: { id: string; title: string; marketplace: string } };
type Found = { offerId: string; price: number; store: string; title: string };

/** Ofertas da fila de outras lojas que são o mesmo produto */
async function fromQueue(o: Ours): Promise<Found[]> {
  const words = searchQuery(o.products.title).split(" ").sort((a, b) => b.length - a.length).slice(0, 2);
  if (!words.length) return [];
  let q = db.from("offers").select("id, price, products!inner(title, marketplace)").eq("status", "queued")
    .neq("products.marketplace", o.products.marketplace).neq("id", o.id);
  for (const w of words) q = q.ilike("products.title", `%${w}%`);
  const { data } = await q.limit(30);
  return ((data || []) as unknown as { id: string; price: number; products: { title: string; marketplace: string } }[])
    .filter((x) => sameItem(o.products.title, x.products.title))
    .map((x) => ({ offerId: x.id, price: Number(x.price), store: x.products.marketplace, title: x.products.title }));
}

/** Mesmo produto na Shopee agora (API oficial): entra pelo antigolpe e, se aprovado, vai para a fila */
async function fromShopee(o: Ours, minScore: number): Promise<Found[]> {
  if (o.products.marketplace === "shopee" || !shopeeEnabled()) return [];
  const list = (await collectShopee(searchQuery(o.products.title), 20, undefined, 1).catch(() => []))
    .filter((r) => sameItem(o.products.title, r.title) && isCheaper(r.price, Number(o.price)))
    .sort((a, b) => a.price - b.price).slice(0, 2);
  for (const raw of list) {
    const r = await ingest(raw, minScore);
    if (r?.status !== "approved") continue;
    await enqueue([r]);
    return [{ offerId: r.offer.id, price: raw.price, store: "shopee", title: raw.title }];
  }
  return [];
}

/**
 * Devolve o id da oferta que vai no lugar (ou null = posta a original).
 * A original sai da fila com o motivo anotado; a trocada herda o lugar dela (topo, se estava no topo).
 */
export async function cheaperElsewhere(o: Ours): Promise<string | null> {
  const cfg = await getSettings();
  const ours = Number(o.price);
  const found = [...await fromQueue(o), ...await fromShopee(o, cfg.minScore)].filter((f) => isCheaper(f.price, ours)).sort((a, b) => a.price - b.price);
  const best = found[0];
  const at = new Date().toISOString();
  if (!best) { await db.from("offers").update({ price_check: { at, cheaper: false } }).eq("id", o.id); return null; }

  const note = `mais barato na ${STORE[best.store] ?? best.store}: ${brl(best.price)} (aqui ${brl(ours)})`;
  // a trocada fica no lugar da original: mesmo topo/horário
  const { data: mine } = await db.from("queue_items").select("queue_id, pin, scheduled_for").eq("offer_id", o.id);
  for (const m of mine || []) {
    const { data: hit } = await db.from("queue_items").select("id").eq("offer_id", best.offerId).eq("queue_id", m.queue_id).maybeSingle();
    if (hit) await db.from("queue_items").update({ pin: m.pin, scheduled_for: m.scheduled_for }).eq("id", hit.id);
    else await db.from("queue_items").insert({ queue_id: m.queue_id, offer_id: best.offerId, pin: m.pin, scheduled_for: m.scheduled_for });
  }
  await db.from("queue_items").delete().eq("offer_id", o.id);
  const reasons = Array.isArray(o.trust_reasons) ? o.trust_reasons : [];
  await db.from("offers").update({ status: "rejected", trust_reasons: [...reasons, note], price_check: { at, cheaper: true, offer_id: best.offerId, store: best.store, price: best.price } }).eq("id", o.id);
  await db.from("offers").update({ price_check: { at, cheaper: false, replaced: o.id } }).eq("id", best.offerId);
  return best.offerId;
}
