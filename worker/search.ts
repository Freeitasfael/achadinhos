/**
 * Busca sob demanda (tela /busca). Para cada pedido pendente da loja:
 *  busca → antigolpe (mesmo score das ofertas automáticas) → link de afiliado dos aprovados → grava em ordem de preço.
 * Não posta nada no grupo: só mostra os links no painel.
 * Filtros (vendedor, avaliação, preço) e ordem: lib/value.ts. Padrão: melhor custo-benefício.
 */
import { db, type RawOffer, type SellerLevel } from "../lib/db";
import { applyFilters, median, valueScore, type SearchFilters } from "../lib/value";
import { getSettings } from "../lib/settings";
import { scoreOffer } from "../lib/trust";
import { filterReason } from "../lib/offer-filter";
import { CaptchaError, isAccessoryFor, mlAffiliateLinks, searchMercadoLivre, titleMatches } from "./collectors/mercadolivre";
import { collectShopee } from "./collectors/shopee";
import { AmazonBlockedError, searchAmazon } from "./collectors/amazon";

export type SearchMarketplace = "mercadolivre" | "shopee" | "amazon";

export interface SearchResult {
  title: string; price: number; listPrice?: number; url: string; affiliateUrl?: string; image?: string;
  seller?: string; official: boolean; score: number; blocked: boolean; approved: boolean; reasons: string[];
  level?: SellerLevel; rating?: number; sold?: number;
  /** custo-benefício 0..100 e o porquê */
  value?: number; why?: string[];
}

const RESULTS = 12;

async function scoreAll(offers: RawOffer[], minScore: number, f: SearchFilters = {}): Promise<SearchResult[]> {
  const extra = { minScore, minDiscount: f.minDiscount ?? 0, minPrice: null, maxPrice: null, freeShippingOnly: !!f.freeShipping };
  const { data: terms } = await db.from("blocked_terms").select("term");
  const blockedTerms = (terms || []).map((t) => t.term as string);
  const out: SearchResult[] = [];
  for (const o of offers) {
    // histórico e blacklist, se o produto/loja já passou pelo sistema
    const [{ data: product }, { data: seller }] = await Promise.all([
      db.from("products").select("id").eq("marketplace", o.marketplace).eq("external_id", o.externalId).maybeSingle(),
      db.from("sellers").select("blacklisted").eq("marketplace", o.marketplace).eq("external_id", o.seller.externalId).maybeSingle(),
    ]);
    const { data: hist } = product
      ? await db.from("price_history").select("price").eq("product_id", product.id).order("captured_at", { ascending: false }).limit(30)
      : { data: [] as { price: number }[] };
    const t = scoreOffer({
      offer: o, blockedTerms, sellerBlacklisted: !!seller?.blacklisted, priceHistory: (hist || []).map((h) => Number(h.price)),
    });
    out.push({
      title: o.title, price: o.price, listPrice: o.listPrice, url: o.url, affiliateUrl: o.affiliateUrl, image: o.imageUrl,
      seller: o.seller.name, official: !!o.seller.isOfficial, score: t.score, blocked: t.blocked,
      level: o.seller.level ?? (o.seller.isOfficial ? (o.marketplace === "shopee" ? "mall" : "oficial") : undefined),
      rating: o.productRating, sold: o.productSales,
      approved: !t.blocked && t.score >= minScore,
      reasons: !t.blocked && t.score < minScore ? [`score ${t.score} abaixo do mínimo ${minScore}`, ...t.reasons] : t.reasons,
    });
    // mesmo filtro das Avaliadas: desconto mínimo e frete grátis (fica na lista, com o motivo, mas não aprovado)
    const why = filterReason({ price: o.price, listPrice: o.listPrice, marketplace: o.marketplace, freeShipping: o.freeShipping }, extra);
    if (why && !t.blocked) { const r = out[out.length - 1]; r.approved = false; r.reasons.unshift(why); }
  }
  // custo-benefício: compara o preço com o dos outros aprovados da mesma busca
  const mid = median(out.filter((r) => r.approved).map((r) => r.price)) || median(out.map((r) => r.price));
  for (const r of out) Object.assign(r, valueScore(r, mid));
  return out;
}

async function run(marketplace: SearchMarketplace, query: string, defaultMinScore: number, f: SearchFilters = {}): Promise<SearchResult[]> {
  const minScore = f.minScore ?? defaultMinScore;
  const inPrice = (o: RawOffer) => (!f.min || o.price >= f.min) && (!f.max || o.price <= f.max);
  if (marketplace === "shopee") {
    // relevância (1) e não "menor preço": menor preço traz acessório barato; a ordem é feita aqui
    const offers = (await collectShopee(query, 50, undefined, 1))
      .filter((o) => titleMatches(o.title, query) && !isAccessoryFor(o.title, query) && inPrice(o)).slice(0, 24);
    return applyFilters(await scoreAll(offers, minScore, f), f).slice(0, RESULTS); // offerLink da Shopee já é o link de afiliado
  }
  if (marketplace === "amazon") {
    // o link do produto já sai com a sua etiqueta (plimofertas-20)
    const offers = await searchAmazon(query, { max: 6, min: f.min, maxPrice: f.max, matches: (t) => titleMatches(t, query) && !isAccessoryFor(t, query) });
    return applyFilters(await scoreAll(offers, minScore, f), f).slice(0, RESULTS);
  }
  const offers = await searchMercadoLivre(query, RESULTS, { min: f.min, max: f.max });
  const results = applyFilters(await scoreAll(offers, minScore, f), f);
  const approved = results.filter((r) => r.approved);
  if (approved.length) {
    const links = await mlAffiliateLinks(approved.map((r) => r.url));
    for (const r of approved) {
      r.affiliateUrl = links[r.url];
      if (!r.affiliateUrl) { r.approved = false; r.reasons.push("não foi possível gerar o link de afiliado"); }
    }
  }
  return results;
}

/** Processa os pedidos pendentes de uma loja (um por vez, do mais antigo ao mais novo) */
export async function processSearches(marketplace: SearchMarketplace, max = 3, onCaptcha?: (e: Error) => void) {
  // pedido que ficou "running" (PC desligou no meio) volta para a fila depois de 20 min
  // Amazon que ficou "running" quase sempre derrubou o servidor: não tenta de novo (senão vira um ciclo de quedas)
  await db.from("searches").update(marketplace === "amazon" ? { status: "error", error: "a busca não terminou; tente de novo" } : { status: "pending" })
    .eq("marketplace", marketplace).eq("status", "running")
    .lt("created_at", new Date(Date.now() - (marketplace === "amazon" ? 6 : 20) * 60e3).toISOString());
  for (let i = 0; i < max; i++) {
    const { data: s } = await db.from("searches").select("*").eq("marketplace", marketplace).eq("status", "pending")
      .order("created_at").limit(1).maybeSingle();
    if (!s) return;
    await db.from("searches").update({ status: "running" }).eq("id", s.id);
    try {
      const cfg = await getSettings();
      // pedido sem filtro (pedidos do grupo): usa o filtro salvo na tela Avaliadas
      const saved: SearchFilters = { minScore: cfg.filter.minScore, minDiscount: cfg.filter.minDiscount || undefined, freeShipping: cfg.filter.freeShippingOnly || undefined,
        min: cfg.filter.minPrice ?? undefined, max: cfg.filter.maxPrice ?? undefined };
      const f = s.filters && Object.keys(s.filters).length ? (s.filters as SearchFilters) : saved;
      const results = await run(marketplace, s.query, cfg.minScore, f);
      await db.from("searches").update({ status: "done", results, error: null, processed_at: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      await db.from("searches").update({ status: "error", error: (e as Error).message, processed_at: new Date().toISOString() }).eq("id", s.id);
      if (e instanceof CaptchaError) { onCaptcha?.(e); return; }
      if (e instanceof AmazonBlockedError) { onCaptcha?.(e); return; } // Amazon pediu captcha: deixa o resto para depois
    }
  }
}
