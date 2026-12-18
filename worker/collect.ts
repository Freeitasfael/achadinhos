import { db, type RawOffer } from "../lib/db";
import { ingest, type Ingested } from "../lib/pipeline";
import { keywordsForRound, nicheFor, type Settings } from "../lib/settings";
import { mixedKeywords } from "../lib/season";
import { dayTheme } from "../lib/day-theme";

/**
 * Palavras da coleta pela mistura combinada (dia a dia + estação + nichos), em rodízio.
 * Com tema do dia, parte delas vira palavras do tema (o número de buscas não muda).
 */
async function roundKeywords(cfg: Settings, round: number, n: number) {
  const theme = await dayTheme();
  const themed = theme.cat ? theme.keywords.map((k) => [theme.cat!, k] as [string, string]) : [];
  return mixedKeywords(keywordsForRound(cfg.nicheKeywords, 0, Number.MAX_SAFE_INTEGER), round, n, new Date(), themed);
}
import { collectShopee, shopeeEnabled } from "./collectors/shopee";
import { CaptchaError, collectMercadoLivre, mlAffiliateLinks, mlEnabled, mlProductCoupons } from "./collectors/mercadolivre";
import { parseProductCoupon } from "../lib/product-coupon";

export const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
export const alert = (message: string, level = "warn") => db.from("alerts").insert({ message, level });

/**
 * ML só coleta onde COLLECT_ML não é "0".
 * No Render fica "0": o ML bloqueia IP de data center (pede captcha/login) e a coleta roda no PC (npm run ml:coleta).
 */
export const mlCollectHere = () => process.env.COLLECT_ML !== "0" && mlEnabled();

/** Buscas na Shopee por coleta: o mesmo número de antes (8), em rodízio pela lista inteira */
export const SHOPEE_KEYWORDS_PER_RUN = 8;

/** Shopee: API oficial, roda de qualquer lugar */
export async function collectShopeeAll(cfg: Settings): Promise<Ingested[]> {
  const approved: Ingested[] = [];
  if (!shopeeEnabled()) return approved;
  const round = Math.floor(Date.now() / (30 * 60 * 1000)); // muda a cada meia hora
  for (const [niche, kw] of await roundKeywords(cfg, round, SHOPEE_KEYWORDS_PER_RUN)) {
    try {
      for (const o of await collectShopee(kw, 15, niche)) {
        const r = await ingest(o, cfg.minScore, cfg.filter); if (r?.status === "approved") approved.push(r);
      }
    } catch (e) { log("shopee", kw, e); await alert(`Shopee falhou (${kw}): ${(e as Error).message}`); }
    await new Promise((r) => setTimeout(r, 2000 + Math.random() * 2000)); // espaço entre buscas (a API reclama de chamadas coladas)
  }
  return approved;
}

/** Buscas por palavra-chave em cada coleta do ML (rodízio pela lista de nichos). Aprovado pelo usuário: 2. */
export const ML_KEYWORDS_PER_RUN = 2;

/** Páginas das ofertas do dia em rodízio: 1 página por coleta, volta ao início a cada ML_PAGES coletas */
const ML_PAGES = 20;
export const mlPageForRound = (now = Date.now()) => (Math.floor(now / (30 * 60e3)) % ML_PAGES) + 1;

/** Produtos do ML já avaliados nas últimas 12 h: seriam barrados de novo (repetição/falso desconto), então nem abre */
async function recentlySeenMl(offers: RawOffer[]): Promise<Set<string>> {
  if (!offers.length) return new Set();
  const { data: prods } = await db.from("products").select("id,external_id")
    .eq("marketplace", "mercadolivre").in("external_id", offers.map((o) => o.externalId));
  if (!prods?.length) return new Set();
  const { data: recent } = await db.from("offers").select("product_id")
    .in("product_id", prods.map((p) => p.id)).gte("created_at", new Date(Date.now() - 12 * 3600e3).toISOString());
  const ids = new Set((recent || []).map((r) => r.product_id));
  return new Set(prods.filter((p) => ids.has(p.id)).map((p) => p.external_id as string));
}

/** Mercado Livre: robô com a sessão logada; devolve as aprovadas já com link de afiliado */
/** Cupom aplicável na página dos aprovados do ML (até 3 por rodada, para não forçar o ML); captcha sobe para pausar o robô */
async function productCoupons(list: Ingested[]) {
  const some = list.slice(0, 3);
  const found = await mlProductCoupons(some.map((p) => p.raw.url)).catch((e) => {
    if (e instanceof CaptchaError) throw e;
    log("cupom dos produtos do ML", e); return {} as Record<string, string | null>;
  });
  let n = 0;
  for (const p of some) {
    const c = parseProductCoupon(found[p.raw.url], p.raw.price);
    if (!c) continue;
    p.raw.coupon = c.text; p.raw.couponPrice = c.price; n++;
    await db.from("offers").update({ coupon_text: c.text, coupon_price: c.price ?? null }).eq("id", p.offer.id);
  }
  if (some.length) log(`cupom na página: ${n} de ${some.length} produtos do ML`);
}

export async function collectMl(cfg: Settings): Promise<{ approved: Ingested[]; captcha: boolean }> {
  const approved: Ingested[] = [];
  try {
    const round = Math.floor(Date.now() / (30 * 60e3));
    const keywords = await roundKeywords(cfg, round, ML_KEYWORDS_PER_RUN);
    const mlOffers = await collectMercadoLivre(8, mlPageForRound(), recentlySeenMl, keywords);
    log(`coleta ML: página ${mlPageForRound()} + buscas: ${keywords.map(([, k]) => k).join(", ")}`);
    const passed: Ingested[] = [];
    for (const o of mlOffers) {
      o.category ??= nicheFor(o.title, cfg.nicheKeywords);
      const r = await ingest(o, cfg.minScore, cfg.filter); if (r?.status === "approved") passed.push(r);
    }
    const links = await mlAffiliateLinks(passed.map((p) => p.raw.url));
    for (const p of passed) {
      const aff = links[p.raw.url];
      if (!aff) { await alert(`ML: não gerou link de afiliado para ${p.raw.title}`); continue; }
      p.raw.affiliateUrl = aff;
      await db.from("products").update({ affiliate_url: aff }).eq("id", p.product.id);
      approved.push(p);
    }
    await productCoupons(approved);
    return { approved, captcha: false };
  } catch (e) {
    const captcha = e instanceof CaptchaError;
    const msg = captcha
      ? `Mercado Livre pediu captcha/login (${(e as Error).message}). Robô ML pausado por 6 h.`
      : `Mercado Livre falhou: ${(e as Error).message}`;
    log(msg); await alert(msg, captcha ? "error" : "warn");
    return { approved, captcha };
  }
}
