/**
 * Aplica o filtro de "mais do mesmo" na fila de verdade (a regra fica em dedupe.ts).
 * Quem sai é tirado da fila como no botão "Tirar da fila", com o motivo anotado.
 * Amazon colada à mão e post com horário marcado nunca saem.
 */
import { db, fetchAll } from "./db";
import { findDuplicates, type DedupeItem } from "./dedupe";

type Row = {
  offer_id: string; scheduled_for: string | null;
  offers: { price: number; commission_rate: number | null; trust_score: number | null; trust_reasons: unknown; created_at: string;
    products: { title: string; marketplace: string } | null } | null;
};

export async function dedupeQueue(defaultCommissionPct: number): Promise<number> {
  const rows = await fetchAll<Row>(() => db.from("queue_items")
    .select("offer_id, scheduled_for, offers!inner(price, commission_rate, trust_score, trust_reasons, created_at, status, products(title, marketplace))")
    .eq("offers.status", "queued").order("id"));

  // a mesma oferta pode estar em mais de uma fila: vira 1 item (travado se qualquer uma for travada)
  const byOffer = new Map<string, DedupeItem & { reasons: string[] }>();
  for (const r of rows) {
    const o = r.offers, p = o?.products;
    if (!o || !p?.title) continue;
    byOffer.set(r.offer_id, {
      offerId: r.offer_id, title: p.title, marketplace: p.marketplace, price: Number(o.price),
      commissionRate: o.commission_rate == null ? null : Number(o.commission_rate), trust: o.trust_score, createdAt: o.created_at,
      locked: !!byOffer.get(r.offer_id)?.locked || p.marketplace === "amazon" || !!r.scheduled_for,
      reasons: Array.isArray(o.trust_reasons) ? o.trust_reasons : [],
    });
  }

  const dups = findDuplicates([...byOffer.values()], defaultCommissionPct / 100);
  for (const { loser, winner } of dups) {
    const reasons = [...(byOffer.get(loser.offerId)?.reasons ?? []), `parecido com outro da fila que rende mais comissão: ${winner.title.slice(0, 60)}`];
    await db.from("queue_items").delete().eq("offer_id", loser.offerId);
    await db.from("offers").update({ status: "rejected", trust_reasons: reasons }).eq("id", loser.offerId);
  }
  return dups.length;
}
