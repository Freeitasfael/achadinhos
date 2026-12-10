/**
 * Rotina de desempenho: olha os últimos 14 dias (posts enviados × cliques de pessoas) e calcula
 * um peso por categoria, loja e faixa de preço. A mistura usa esses pesos para escolher o próximo post.
 * Não muda quantos posts saem nem os horários — só QUAIS produtos ganham a vez.
 */
import { db } from "./db";
import { priceBand, weightsFrom } from "./track";

export const PERF_DAYS = 14;
type Dim = "category" | "marketplace" | "price";

/** Lê tudo de uma consulta, de 1000 em 1000 (limite do Supabase) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function all<T>(q: () => { range: (a: number, b: number) => PromiseLike<{ data: any }> }): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data } = await q().range(i, i + 999);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

export type OfferInfo = { category: string; marketplace: string; price: number; title: string };

/** Posts e cliques por oferta no período (base da rotina e da tela Desempenho) */
export async function offerStats(days = PERF_DAYS) {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  type S = { offer_id: string; offers: { price: number; products: { category: string | null; marketplace: string; title: string } | null } | null };
  const sends = await all<S>(() => db.from("sends").select("offer_id, offers(price, products(category, marketplace, title))")
    .eq("status", "ok").gte("sent_at", since).order("sent_at"));
  type C = { short_links: { offer_id: string } | null };
  const clicks = await all<C>(() => db.from("clicks").select("short_links(offer_id)").eq("bot", false).gte("clicked_at", since).order("id"));
  const offers = new Map<string, OfferInfo & { clicks: number }>();
  for (const s of sends) {
    const p = s.offers?.products; if (!p || offers.has(s.offer_id)) continue;
    offers.set(s.offer_id, { category: p.category || "outros", marketplace: p.marketplace, price: Number(s.offers!.price), title: p.title, clicks: 0 });
  }
  for (const c of clicks) { const o = c.short_links && offers.get(c.short_links.offer_id); if (o) o.clicks++; }
  return offers;
}

export function groupBy(offers: Map<string, OfferInfo & { clicks: number }>, dim: Dim) {
  const m = new Map<string, { key: string; posts: number; clicks: number }>();
  for (const o of offers.values()) {
    const key = dim === "price" ? priceBand(o.price) : o[dim];
    const r = m.get(key) ?? { key, posts: 0, clicks: 0 };
    r.posts++; r.clicks += o.clicks; m.set(key, r);
  }
  return [...m.values()];
}

export async function refreshWeights() {
  const offers = await offerStats();
  if (!offers.size) return;
  const now = new Date().toISOString();
  for (const dim of ["category", "marketplace", "price"] as Dim[]) {
    const rows = weightsFrom(groupBy(offers, dim)).map((r) => ({ dim, key: r.key, posts: r.posts, clicks: r.clicks, weight: r.weight, updated_at: now }));
    if (rows.length) await db.from("perf_weights").upsert(rows, { onConflict: "dim,key" });
  }
  console.log(new Date().toISOString(), `[desempenho] pesos atualizados com ${offers.size} posts`);
}

type OfferGroup = { id: string; name: string | null; channel: string; external_id: string; members: number | null };
/** Grupos que recebem ofertas: ativos e ligados a uma fila ativa (os outros grupos do WhatsApp ficam de fora) */
export async function offerGroups(): Promise<OfferGroup[]> {
  const { data } = await db.from("queues").select("queue_groups(groups(id, name, channel, external_id, members, active))").eq("active", true);
  const out = new Map<string, OfferGroup>();
  for (const q of data || []) for (const qg of (q.queue_groups || []) as unknown as { groups: (OfferGroup & { active: boolean }) | null }[]) {
    if (qg.groups?.active) out.set(qg.groups.id, qg.groups);
  }
  return [...out.values()];
}

let cache: { at: number; w: Map<string, number> } | null = null;
/** Peso de um item da fila = categoria × loja × faixa de preço (1 quando ainda não há dados) */
export async function weightFn(): Promise<(i: { category?: string | null; marketplace?: string | null; price?: number | null }) => number> {
  if (!cache || Date.now() - cache.at > 10 * 60_000) {
    const { data } = await db.from("perf_weights").select("dim, key, weight");
    cache = { at: Date.now(), w: new Map((data || []).map((r) => [`${r.dim}|${r.key}`, Number(r.weight)])) };
  }
  const w = cache.w;
  if (!w.size) return () => 1;
  return (i) => (w.get(`category|${i.category || "outros"}`) ?? 1) * (w.get(`marketplace|${i.marketplace}`) ?? 1)
    * (i.price != null ? w.get(`price|${priceBand(i.price)}`) ?? 1 : 1);
}
