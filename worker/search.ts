/**
 * Busca sob demanda (tela /busca). Para cada pedido pendente da loja:
 *  busca → antigolpe (mesmo score das ofertas automáticas) → link de afiliado dos aprovados → grava em ordem de preço.
 * Não posta nada no grupo: só mostra os links no painel.
 */
import { db, type RawOffer } from "../lib/db";
import { getSettings } from "../lib/settings";
import { scoreOffer } from "../lib/trust";
import { CaptchaError, isAccessoryFor, mlAffiliateLinks, searchMercadoLivre, titleMatches } from "./collectors/mercadolivre";
import { collectShopee } from "./collectors/shopee";

export type SearchMarketplace = "mercadolivre" | "shopee";

export interface SearchResult {
  title: string; price: number; listPrice?: number; url: string; affiliateUrl?: string; image?: string;
  seller?: string; official: boolean; score: number; blocked: boolean; approved: boolean; reasons: string[];
}

const RESULTS = 12;

async function scoreAll(offers: RawOffer[], minScore: number): Promise<SearchResult[]> {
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
      approved: !t.blocked && t.score >= minScore,
      reasons: !t.blocked && t.score < minScore ? [`score ${t.score} abaixo do mínimo ${minScore}`, ...t.reasons] : t.reasons,
    });
  }
  return out.sort((a, b) => a.price - b.price);
}

async function run(marketplace: SearchMarketplace, query: string, minScore: number): Promise<SearchResult[]> {
  if (marketplace === "shopee") {
    // relevância (1) e não "menor preço": menor preço traz acessório barato; a ordem por preço é feita aqui
    const offers = (await collectShopee(query, 50, undefined, 1))
      .filter((o) => titleMatches(o.title, query) && !isAccessoryFor(o.title, query))
      .sort((a, b) => a.price - b.price).slice(0, RESULTS);
    return scoreAll(offers, minScore); // offerLink da Shopee já é o link de afiliado
  }
  const offers = await searchMercadoLivre(query, RESULTS);
  const results = await scoreAll(offers, minScore);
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
  await db.from("searches").update({ status: "pending" }).eq("marketplace", marketplace).eq("status", "running")
    .lt("created_at", new Date(Date.now() - 20 * 60e3).toISOString());
  for (let i = 0; i < max; i++) {
    const { data: s } = await db.from("searches").select("*").eq("marketplace", marketplace).eq("status", "pending")
      .order("created_at").limit(1).maybeSingle();
    if (!s) return;
    await db.from("searches").update({ status: "running" }).eq("id", s.id);
    try {
      const cfg = await getSettings();
      const results = await run(marketplace, s.query, cfg.minScore);
      await db.from("searches").update({ status: "done", results, error: null, processed_at: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      await db.from("searches").update({ status: "error", error: (e as Error).message, processed_at: new Date().toISOString() }).eq("id", s.id);
      if (e instanceof CaptchaError) { onCaptcha?.(e); return; }
    }
  }
}
