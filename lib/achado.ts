/**
 * Achado do dia: 1 vez por dia, no horário em que o grupo mais clica, o post da vez vira o "achado do dia":
 * o produto de melhor nota (lib/score.ts) com bom desconto, com um selo no topo.
 * Não é um post a mais: ele ocupa a vez de um post normal (o ritmo de envio não muda).
 */
import { db, fetchAll } from "./db";

const TZ = "America/Sao_Paulo";
/** Sem cliques suficientes para saber o pico, usa meio-dia (o maior pico até 11/12/2026) */
export const DEFAULT_HOUR = 12;
/** Mínimo de cliques nos últimos 14 dias para confiar no horário de pico */
export const MIN_CLICKS = 50;
/** O achado precisa ter pelo menos esse desconto (senão não é achado) */
export const MIN_DISCOUNT = 0.2;

export const spHour = (d: Date) => Number(d.toLocaleString("en-US", { timeZone: TZ, hour: "2-digit", hour12: false })) % 24;
export const spDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ }); // 2026-12-11

/** Hora com mais cliques entre 9h e 21h (o envio vai das 8h às 22h); com poucos cliques, meio-dia */
export function peakHour(clickHours: number[], minClicks = MIN_CLICKS): number {
  if (clickHours.length < minClicks) return DEFAULT_HOUR;
  const per = Array(24).fill(0);
  for (const h of clickHours) per[h]++;
  let best = DEFAULT_HOUR;
  for (let h = 9; h <= 21; h++) if (per[h] > per[best]) best = h;
  return best;
}

export const discountOf = (price: number, listPrice?: number | null) =>
  listPrice && listPrice > price ? 1 - price / listPrice : 0;

/** Menor preço que já vimos: pelo menos 3 registros em 3 dias diferentes e o preço de agora é o menor */
export function isLowestSeen(price: number, history: { price: number; at: string }[]): boolean {
  const days = new Set(history.map((h) => h.at.slice(0, 10)));
  if (days.size < 3) return false;
  return price <= Math.min(...history.map((h) => Number(h.price)));
}

/** Selo que vai no topo do post */
export function achadoHeader(lowest: boolean): string {
  return ["🏆 *ACHADO DO DIA*", lowest ? "📉 O menor preço que já vimos nesse produto" : "O melhor que encontrei hoje", "", ""].join("\n");
}

export type AchadoCfg = { on: boolean; hour: number | null; last: string | null };

export async function achadoConfig(): Promise<AchadoCfg> {
  const { data } = await db.from("settings").select("achado_on, achado_hour, achado_last").eq("id", 1).single();
  return { on: data?.achado_on ?? true, hour: data?.achado_hour ?? null, last: data?.achado_last ?? null };
}

let peakCache: { at: number; hour: number; clicks: number } | null = null;
/** Horário de pico pelos cliques de pessoas nos últimos 14 dias (guardado por 1 hora) */
export async function autoPeak(): Promise<{ hour: number; clicks: number }> {
  if (!peakCache || Date.now() - peakCache.at > 3600_000) {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const rows = await fetchAll<{ clicked_at: string }>(() =>
      db.from("clicks").select("clicked_at").eq("bot", false).gte("clicked_at", since).order("id"));
    peakCache = { at: Date.now(), hour: peakHour(rows.map((r) => spHour(new Date(r.clicked_at)))), clicks: rows.length };
  }
  return peakCache;
}

/** É hora do achado agora? (ligado, na hora certa e ainda não saiu hoje) */
export async function achadoDue(now = new Date()): Promise<boolean> {
  const cfg = await achadoConfig();
  if (!cfg.on || cfg.last === spDay(now)) return false;
  const hour = cfg.hour ?? (await autoPeak()).hour;
  return spHour(now) === hour;
}

/** Reserva o achado de hoje: só uma cópia do robô consegue */
export async function claimAchado(now = new Date()): Promise<boolean> {
  const today = spDay(now);
  const { data } = await db.from("settings").update({ achado_last: today })
    .eq("id", 1).or(`achado_last.is.null,achado_last.lt.${today}`).select("id");
  return !!data?.length;
}

/** O produto já esteve mais barato antes? (para o selo "menor preço que já vimos") */
export async function lowestSeen(productId: string, price: number): Promise<boolean> {
  const { data } = await db.from("price_history").select("price, captured_at").eq("product_id", productId)
    .order("captured_at", { ascending: false }).limit(200);
  return isLowestSeen(price, (data || []).map((r) => ({ price: Number(r.price), at: r.captured_at })));
}
