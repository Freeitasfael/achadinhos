import type { RawOffer } from "./db";

/**
 * Filtro antigolpe. Score 0..100 + motivos.
 * blocked=true descarta sem passar por fila, independente do score.
 * Regras "teto" (cap) limitam o score máximo: nenhum bônus (ex.: loja oficial) consegue compensar.
 */
const OFFICIAL_DOMAINS = [
  "shopee.com.br", "s.shopee.com.br", "shp.ee",
  "amazon.com.br", "amzn.to",
  "mercadolivre.com.br", "mercadolivre.com", "produto.mercadolivre.com.br", "meli.la",
];

/** Score máximo de uma oferta com falso desconto (sempre abaixo de qualquer MIN_TRUST_SCORE razoável) */
export const FAKE_DISCOUNT_CAP = 40;

/** Teto para marca premium vendida por loja comum (fica abaixo da nota mínima) */
export const PREMIUM_UNVERIFIED_CAP = 40;

/** Marcas/produtos caros e muito falsificados: só passam com loja oficial ou vendedor muito forte */
const PREMIUM = /\b(iphone|apple\s*watch|airpods|macbook|ipad|playstation|ps5|xbox\s*series|nintendo\s*switch|galaxy\s*(s|z)\s*\d|havaianas|jbl|mac\s+cosmetics|boca\s*rosa|vult|eudora|o\s*boticario|natura|lancome|dior|carolina\s*herrera|paco\s*rabanne|nike|adidas|stanley)\b/;
/** Acessório "para iPhone" não é o produto premium (capinha, película, controle compatível...) */
const ACCESSORY = /\b(capa|capinha|case|pelicula|cabo|carregador|suporte|compativel|pulseira|skin|adesivo|para\s+(iphone|ps5|apple))\b/;

export interface TrustInput {
  offer: RawOffer;
  blockedTerms: string[];
  sellerBlacklisted: boolean;
  priceHistory: number[];   // preços anteriores (mais recente primeiro)
}

export interface TrustResult { score: number; blocked: boolean; reasons: string[] }

/** minúsculas e sem acento: "Réplica" → "replica" */
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function domainOk(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    return OFFICIAL_DOMAINS.some((d) => h === d || h.endsWith("." + d));
  } catch { return false; }
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function scoreOffer({ offer, blockedTerms, sellerBlacklisted, priceHistory }: TrustInput): TrustResult {
  const reasons: string[] = [];
  let score = 50;
  let cap = 100;
  let blocked = false;
  const title = norm(offer.title);
  const s = offer.seller;

  // Bloqueios duros
  if (sellerBlacklisted) { blocked = true; reasons.push("loja na blacklist"); }
  const term = blockedTerms.find((t) => t && title.includes(norm(t)));
  if (term) { blocked = true; reasons.push(`termo proibido: "${term}"`); }
  for (const u of [offer.url, offer.affiliateUrl].filter(Boolean) as string[]) {
    if (!domainOk(u)) { blocked = true; reasons.push(`link fora de domínio oficial: ${u}`); break; }
  }
  if (!offer.price || !Number.isFinite(offer.price) || offer.price <= 0) { blocked = true; reasons.push("preço inválido"); }

  // Vendedor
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

  // Marca premium (iPhone, PS5, Havaianas, maquiagem de marca...): só com loja oficial ou vendedor muito forte
  if (PREMIUM.test(title) && !ACCESSORY.test(title)) {
    const strong = s.isOfficial || ((s.rating ?? 0) >= 4.8 && (s.sales ?? 0) >= 5000);
    if (strong) reasons.push("+ marca premium com loja confiável");
    else { cap = Math.min(cap, PREMIUM_UNVERIFIED_CAP); reasons.push("- marca premium sem loja oficial (risco de falsificado)"); }
  }

  // Produto
  if (offer.productRating != null && offer.productRating < 4.0) { score -= 20; reasons.push("- produto mal avaliado"); }
  if (offer.productSales != null) {
    if (offer.productSales >= 500) { score += 10; reasons.push("+ produto muito vendido"); }
    else if (offer.productSales < 10) { score -= 15; reasons.push("- produto quase sem vendas"); }
  }

  // Desconto suspeito
  const claimsDiscount = !!offer.listPrice && offer.listPrice > offer.price;
  if (claimsDiscount) {
    const off = 1 - offer.price / offer.listPrice!;
    if (off >= 0.8) {
      // loja nova = poucas vendas, ou reputação desconhecida e não oficial
      const newStore = !s.isOfficial && (s.sales == null || s.sales < 100);
      if (newStore) { blocked = true; reasons.push(`desconto de ${Math.round(off * 100)}% com loja nova (padrão de golpe)`); }
      else { score -= 35; reasons.push(`- desconto suspeito (${Math.round(off * 100)}%)`); }
    }
  }

  // Histórico de preço
  if (priceHistory.length >= 3) {
    const med = median(priceHistory);
    const min = Math.min(...priceHistory);
    if (offer.price >= med * 0.98) {
      if (claimsDiscount) {
        // "De R$ X por R$ Y", mas Y é o preço de sempre → falso desconto. Teto, não só penalidade.
        cap = Math.min(cap, FAKE_DISCOUNT_CAP);
        reasons.push("- falso desconto: preço igual ao normal do histórico");
      } else {
        score -= 15; reasons.push("- preço não está abaixo do normal");
      }
    } else if (offer.price <= min) { score += 10; reasons.push("+ menor preço registrado"); }
    if (offer.price < med * 0.3) { score -= 30; reasons.push("- queda de preço anormal"); }
  }

  score = Math.max(0, Math.min(cap, 100, score));
  return { score, blocked, reasons };
}
