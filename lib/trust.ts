import type { RawOffer } from "./db";

/**
 * Filtro antigolpe. Score 0..100 + motivos.
 * blocked=true descarta sem passar por fila, independente do score.
 */
const OFFICIAL_DOMAINS = [
  "shopee.com.br", "s.shopee.com.br", "shp.ee",
  "amazon.com.br", "amzn.to",
  "mercadolivre.com.br", "mercadolivre.com", "produto.mercadolivre.com.br",
];

export interface TrustInput {
  offer: RawOffer;
  blockedTerms: string[];
  sellerBlacklisted: boolean;
  priceHistory: number[];   // preços anteriores (mais recente primeiro)
}

export interface TrustResult { score: number; blocked: boolean; reasons: string[] }

export function domainOk(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return OFFICIAL_DOMAINS.some((d) => h === d || h.endsWith("." + d));
  } catch { return false; }
}

export function scoreOffer({ offer, blockedTerms, sellerBlacklisted, priceHistory }: TrustInput): TrustResult {
  const reasons: string[] = [];
  let score = 50;
  let blocked = false;
  const title = offer.title.toLowerCase();

  // Bloqueios duros
  if (sellerBlacklisted) { blocked = true; reasons.push("loja na blacklist"); }
  const term = blockedTerms.find((t) => title.includes(t.toLowerCase()));
  if (term) { blocked = true; reasons.push(`termo proibido: "${term}"`); }
  for (const u of [offer.url, offer.affiliateUrl].filter(Boolean) as string[]) {
    if (!domainOk(u)) { blocked = true; reasons.push("link fora de domínio oficial"); }
  }
  if (!offer.price || offer.price <= 0) { blocked = true; reasons.push("preço inválido"); }

  // Vendedor
  const s = offer.seller;
  if (s.isOfficial) { score += 25; reasons.push("+ loja oficial"); }
  if (s.rating != null) {
    if (s.rating >= 4.8) { score += 15; reasons.push("+ loja nota ≥ 4.8"); }
    else if (s.rating >= 4.5) { score += 8; }
    else if (s.rating < 4.2) { score -= 25; reasons.push("- loja nota baixa"); }
  }
  if (s.sales != null) {
    if (s.sales >= 5000) { score += 10; reasons.push("+ loja com muitas vendas"); }
    else if (s.sales < 100) { score -= 20; reasons.push("- loja com poucas vendas"); }
  }

  // Produto
  if (offer.productRating != null && offer.productRating < 4.0) { score -= 20; reasons.push("- produto mal avaliado"); }
  if (offer.productSales != null) {
    if (offer.productSales >= 500) { score += 10; reasons.push("+ produto muito vendido"); }
    else if (offer.productSales < 10) { score -= 15; reasons.push("- produto quase sem vendas"); }
  }

  // Desconto suspeito
  if (offer.listPrice && offer.listPrice > offer.price) {
    const off = 1 - offer.price / offer.listPrice;
    if (off >= 0.8) { score -= 35; reasons.push(`- desconto suspeito (${Math.round(off * 100)}%)`); }
  }

  // Falso desconto: preço "promo" igual/maior que a mediana recente
  if (priceHistory.length >= 3) {
    const sorted = [...priceHistory].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const min = sorted[0];
    if (offer.price > median * 0.98) { score -= 15; reasons.push("- preço não está abaixo do normal"); }
    if (offer.price <= min) { score += 10; reasons.push("+ menor preço registrado"); }
    if (offer.price < median * 0.3) { score -= 30; reasons.push("- queda de preço anormal"); }
  }

  score = Math.max(0, Math.min(100, score));
  return { score, blocked, reasons };
}
