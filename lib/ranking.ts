/**
 * Fila por nota de "quanto rende" (lib/score.ts) em vez de ordem de chegada.
 * O envio escolhe entre os primeiros daqui; fotos e textos da IA são preparados para os mesmos produtos.
 */
import { db, fetchAll } from "./db";
import { weightFn } from "./perf";
import { getSettings } from "./settings";
import { earnScore, MAX_QUEUE_DAYS } from "./score";
import { pollBoost } from "./poll";
import { dayTheme, inTheme } from "./day-theme";
import { isPeak, isStrong, peakFactor, strongCut } from "./peak";
import { spHour } from "./achado";

type Row = {
  id: string; offer_id: string; queue_id: string; created_at: string; pin: number | null;
  offers: { price: number; list_price: number | null; commission_rate: number | null; created_at: string;
    products: { category: string | null; marketplace: string; title: string } | null } | null;
};

/** `theme` = produto do tema do dia (lib/day-theme.ts) */
/** `strong` = oferta forte (lib/peak.ts): usada também para decidir quem ganha foto com IA */
export type Ranked = { id: string; offerId: string; score: number; pin: number | null; theme?: boolean; strong?: boolean };

/** Peso do produto do tema do dia: com a regra de alternar tema/outro (lib/mix.ts) ocupa ~40–50% dos posts */
export const THEME_BOOST = 5;

/**
 * Ordem de saída: primeiro os fixados no painel (furar fila/arrastar), depois pela nota.
 * `themeFirst` (pico com tema do dia): os do tema vêm antes de todos os de fora, cada grupo pela nota.
 */
export function sortRanked(items: Ranked[], themeFirst = false): Ranked[] {
  return [...items].sort((a, b) => (a.pin ?? Infinity) - (b.pin ?? Infinity)
    || (themeFirst ? Number(!!b.theme) - Number(!!a.theme) : 0) || b.score - a.score);
}

/** ids de queue_items na ordem de saída (opcionalmente só de uma fila), com a nota */
export async function rankedQueue(queueId?: string, now = new Date()): Promise<Ranked[]> {
  const [rows, weight, cfg, theme] = await Promise.all([
    fetchAll<Row>(() => {
      const q = db.from("queue_items")
        .select("id, offer_id, queue_id, created_at, pin, offers(price, list_price, commission_rate, created_at, products(category, marketplace, title))");
      return (queueId ? q.eq("queue_id", queueId) : q).order("id");
    }),
    weightFn(), getSettings(), dayTheme(now),
  ]);
  const boost = await pollBoost(); // o que o grupo pediu na enquete da semana sobe na fila
  const rate = cfg.defaultCommissionPct / 100;
  const base = rows.filter((r) => r.offers).map((r) => {
    const o = r.offers!, p = o.products;
    const score = earnScore({
      price: Number(o.price), listPrice: o.list_price, commissionRate: o.commission_rate, createdAt: o.created_at ?? r.created_at,
      clickWeight: weight({ category: p?.category, marketplace: p?.marketplace, price: Number(o.price) }),
    }, rate) * (boost.get(p?.category ?? "") ?? 1);
    return { r, score, theme: inTheme(theme.cat, p ?? {}, theme.keywords) };
  });
  return rankItems(base.map(({ r, score, theme: t }) => ({ id: r.id, offerId: r.offer_id, score, pin: r.pin, theme: t,
    price: Number(r.offers!.price), listPrice: r.offers!.list_price })), spHour(now));
}

/**
 * Nota do dia + ordem de saída. No pico, com tema do dia na fila, o tema continua na frente (decisão do Rafael
 * em 18/12/2026): o peso de pico só ordena os fortes antes dos fracos dentro do tema e dentro dos de fora.
 * Sem tema (automático), o pico vale para todos como sempre.
 */
export function rankItems(items: (Ranked & { price: number; listPrice?: number | null })[], hour: number): Ranked[] {
  const base = items.map((b) => ({ score: b.score, price: b.price, listPrice: b.listPrice, theme: !!b.theme }));
  const final = dayAdjust(base, hour), strong = strongFlags(base);
  const themeFirst = isPeak(hour) && items.some((b) => b.theme);
  return sortRanked(items.map((b, i) => ({ id: b.id, offerId: b.offerId, score: final[i], pin: b.pin, theme: b.theme, strong: strong[i] })), themeFirst);
}

/**
 * Ajuste do dia sobre a nota: tema do dia (× THEME_BOOST) e horário de pico (ofertas fortes — baratas
 * com desconto grande ou nota no topo — sobem no pico e esperam fora dele).
 */
export function dayAdjust(items: { score: number; price: number; listPrice?: number | null; theme: boolean }[], hour: number): number[] {
  const strong = strongFlags(items);
  return items.map((b, i) => b.score * peakFactor(strong[i], hour) * (b.theme ? THEME_BOOST : 1));
}

/** Quem é oferta forte na fila (lib/peak.ts), pela nota antes do ajuste do dia */
export function strongFlags(items: { score: number; price: number; listPrice?: number | null }[]): boolean[] {
  const cut = strongCut(items.map((b) => b.score));
  return items.map((b) => isStrong(b, b.score, cut));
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
