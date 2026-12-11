/**
 * Fila por nota de "quanto rende" (lib/score.ts) em vez de ordem de chegada.
 * O envio escolhe entre os primeiros daqui; fotos e textos da IA são preparados para os mesmos produtos.
 */
import { db, fetchAll } from "./db";
import { weightFn } from "./perf";
import { getSettings } from "./settings";
import { earnScore, MAX_QUEUE_DAYS } from "./score";
import { pollBoost } from "./poll";

type Row = {
  id: string; offer_id: string; queue_id: string; created_at: string; pin: number | null;
  offers: { price: number; list_price: number | null; commission_rate: number | null; created_at: string;
    products: { category: string | null; marketplace: string } | null } | null;
};

export type Ranked = { id: string; offerId: string; score: number; pin: number | null };

/** Ordem de saída: primeiro os fixados no painel (furar fila/arrastar), depois pela nota */
export function sortRanked(items: Ranked[]): Ranked[] {
  return [...items].sort((a, b) => (a.pin ?? Infinity) - (b.pin ?? Infinity) || b.score - a.score);
}

/** ids de queue_items na ordem de saída (opcionalmente só de uma fila), com a nota */
export async function rankedQueue(queueId?: string): Promise<Ranked[]> {
  const [rows, weight, cfg] = await Promise.all([
    fetchAll<Row>(() => {
      const q = db.from("queue_items")
        .select("id, offer_id, queue_id, created_at, pin, offers(price, list_price, commission_rate, created_at, products(category, marketplace))");
      return (queueId ? q.eq("queue_id", queueId) : q).order("id");
    }),
    weightFn(), getSettings(),
  ]);
  const boost = await pollBoost(); // o que o grupo pediu na enquete da semana sobe na fila
  const rate = cfg.defaultCommissionPct / 100;
  return sortRanked(rows.filter((r) => r.offers).map((r) => {
    const o = r.offers!, p = o.products;
    const score = earnScore({
      price: Number(o.price), listPrice: o.list_price, commissionRate: o.commission_rate, createdAt: o.created_at ?? r.created_at,
      clickWeight: weight({ category: p?.category, marketplace: p?.marketplace, price: Number(o.price) }),
    }, rate) * (boost.get(p?.category ?? "") ?? 1);
    return { id: r.id, offerId: r.offer_id, score, pin: r.pin };
  }));
}

/** Tira da fila o que passou de MAX_QUEUE_DAYS dias esperando (preço e estoque já podem ter mudado) */
export async function pruneOldQueue(): Promise<number> {
  const limit = new Date(Date.now() - MAX_QUEUE_DAYS * 864e5).toISOString();
  type Old = { id: string; offer_id: string; offers: { trust_reasons: unknown; products: { marketplace: string } | null } | null };
  const rows = await fetchAll<Old>(() => db.from("queue_items").select("id, offer_id, offers(trust_reasons, products(marketplace))")
    .lt("created_at", limit).is("scheduled_for", null).order("id"));
  const old = rows.filter((r) => r.offers?.products?.marketplace !== "amazon"); // Amazon colada à mão fica
  for (const it of old) {
    const reasons = Array.isArray(it.offers?.trust_reasons) ? it.offers!.trust_reasons as string[] : [];
    await db.from("queue_items").delete().eq("id", it.id);
    await db.from("offers").update({ status: "rejected", trust_reasons: [...reasons, `ficou mais de ${MAX_QUEUE_DAYS} dias na fila`] })
      .eq("id", it.offer_id).eq("status", "queued");
  }
  return old.length;
}
