/**
 * Horário de pico (pedido em 18/12/2026, cliques de 10 a 18/12): as ofertas "fortes" ganham peso extra
 * nas horas em que o grupo mais clica e ficam um pouco guardadas fora delas.
 * Não muda quantos posts saem nem o horário: só QUAIS produtos ganham a vez.
 */

/** Horas de pico (São Paulo): 12h–12h59 e 20h–22h59 */
export const PEAK_HOURS = [12, 20, 21, 22];
/** Peso extra da oferta forte no pico */
export const PEAK_BOOST = 1.8;
/** Fora do pico a oferta forte perde um pouco de peso, para sobrar para o pico (a fila descarta com 3 dias) */
export const OFF_PEAK_HOLD = 0.8;

/** Oferta forte: até R$ 50 com pelo menos 50% de desconto, ou nota entre as 10% melhores da fila */
export const STRONG_MAX_PRICE = 50;
export const STRONG_MIN_DISCOUNT = 0.5;
export const STRONG_TOP_SHARE = 0.1;

export const isPeak = (hour: number) => PEAK_HOURS.includes(hour);

/** Nota mínima para estar entre as STRONG_TOP_SHARE melhores (Infinity com fila vazia) */
export function strongCut(scores: number[]): number {
  if (!scores.length) return Infinity;
  const sorted = [...scores].sort((a, b) => b - a);
  return sorted[Math.max(0, Math.ceil(sorted.length * STRONG_TOP_SHARE) - 1)];
}

export function isStrong(o: { price: number; listPrice?: number | null }, score: number, cut: number): boolean {
  const list = Number(o.listPrice) || 0;
  const discount = list > o.price ? 1 - o.price / list : 0;
  return (o.price <= STRONG_MAX_PRICE && discount >= STRONG_MIN_DISCOUNT) || score >= cut;
}

/** Multiplicador da nota pela hora: só mexe nas ofertas fortes */
export function peakFactor(strong: boolean, hour: number): number {
  if (!strong) return 1;
  return isPeak(hour) ? PEAK_BOOST : OFF_PEAK_HOLD;
}
