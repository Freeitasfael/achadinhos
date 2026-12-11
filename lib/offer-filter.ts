/**
 * Filtro das ofertas escolhido pelo usuário (tela Avaliadas), aplicado DEPOIS do antigolpe.
 * - Golpe (termo proibido, loja bloqueada, link falso, desconto de 80%+ com loja nova) continua SEMPRE barrado.
 * - Repetido (já na fila / já postado) continua barrado: é proteção do grupo, não gosto.
 * - O resto o usuário ajusta: nota mínima, desconto mínimo, faixa de preço, só frete grátis.
 * O padrão é o antigolpe puro (nota 70, sem outras exigências).
 */

export type OfferFilter = {
  minScore: number;          // nota antigolpe mínima (0 = passa tudo que não é golpe)
  minDiscount: number;       // % de desconto mínimo (0 = qualquer)
  minPrice: number | null;
  maxPrice: number | null;
  freeShippingOnly: boolean; // só ML informa frete; Shopee/Amazon não são barradas por isso
};
export const DEFAULT_FILTER: OfferFilter = { minScore: 70, minDiscount: 0, minPrice: null, maxPrice: null, freeShippingOnly: false };

export function filterFrom(json: unknown, minScore: number): OfferFilter {
  const j = (json && typeof json === "object" ? json : {}) as Partial<OfferFilter>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  return {
    minScore: Math.max(0, Math.min(100, Math.round(minScore))),
    minDiscount: Math.max(0, Math.min(90, Math.round(Number(j.minDiscount) || 0))),
    minPrice: n(j.minPrice), maxPrice: n(j.maxPrice), freeShippingOnly: !!j.freeShippingOnly,
  };
}

export function isDefault(f: OfferFilter) {
  return f.minScore === 70 && !f.minDiscount && !f.minPrice && !f.maxPrice && !f.freeShippingOnly;
}

export type FilterOffer = { price: number; listPrice?: number | null; marketplace: string; freeShipping?: boolean | null };

/** Motivo de barrar pelo filtro do usuário (null = passa). A nota é vista à parte. */
export function filterReason(o: FilterOffer, f: OfferFilter): string | null {
  const off = o.listPrice && o.listPrice > o.price ? Math.round((1 - o.price / o.listPrice) * 100) : 0;
  if (f.minDiscount && off < f.minDiscount) return `filtro: desconto de ${off}% (você pediu ${f.minDiscount}% ou mais)`;
  if (f.minPrice && o.price < f.minPrice) return `filtro: preço abaixo de ${money(f.minPrice)}`;
  if (f.maxPrice && o.price > f.maxPrice) return `filtro: preço acima de ${money(f.maxPrice)}`;
  if (f.freeShippingOnly && o.marketplace === "mercadolivre" && !o.freeShipping) return "filtro: sem frete grátis";
  return null;
}
const money = (n: number) => `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Motivos que são repetição (não mudam com o filtro) */
export const isRepeat = (r: string) => /^já |já postado|parecido com outro|preço caiu, mas foi postado/.test(r);
export const isFilter = (r: string) => r.startsWith("filtro:");

export type Kind = "golpe" | "repetido" | "filtro" | "nota" | "ok" | "outro";
export const KIND_LABEL: Record<Kind, string> = {
  golpe: "Golpe / proibido", repetido: "Repetido", filtro: "Seu filtro", nota: "Nota baixa", ok: "Aprovada", outro: "Tirada da fila / outros",
};

/** Por que essa oferta ficou de fora (ou passou) */
export function classify(o: { status: string; trust_score: number; trust_reasons: string[] | null }, minScore: number): Kind {
  const r = o.trust_reasons || [];
  if (o.status === "blocked") return "golpe";
  if (["approved", "queued", "sent"].includes(o.status) && !r.some(isRepeat)) return "ok";
  if (r.some(isRepeat)) return "repetido";
  if (r.some(isFilter)) return "filtro";
  if (o.trust_score < minScore) return "nota";
  return o.status === "rejected" ? "outro" : "ok"; // tirada da fila à mão, teste…
}

export type SimRow = { status: string; trust_score: number; trust_reasons: string[] | null; price: number; list_price: number | null; marketplace: string; free_shipping: boolean | null };

/** Com o filtro X, essa oferta passaria? (golpe e repetido nunca passam) */
export function wouldPass(o: SimRow, f: OfferFilter): boolean {
  if (o.status === "blocked" || (o.trust_reasons || []).some(isRepeat)) return false;
  if (o.trust_score < f.minScore) return false;
  return !filterReason({ price: Number(o.price), listPrice: o.list_price == null ? null : Number(o.list_price), marketplace: o.marketplace, freeShipping: o.free_shipping }, f);
}

export function simulate(rows: SimRow[], now: OfferFilter, next: OfferFilter) {
  let before = 0, after = 0;
  const gained: number[] = [], lost: number[] = [];
  rows.forEach((o, i) => {
    const a = wouldPass(o, now), b = wouldPass(o, next);
    if (a) before++;
    if (b) after++;
    if (b && !a) gained.push(i);
    if (a && !b) lost.push(i);
  });
  return { total: rows.length, before, after, gained, lost };
}

/** Texto curto da nota: "Nota 55 de 70 (faltou 15)" */
export function scoreText(score: number, min: number) {
  return score >= min ? `Nota ${score} (mínimo ${min})` : `Nota ${score} de ${min} — faltou ${min - score}`;
}
