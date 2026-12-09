import { db } from "../lib/db";
import { ingest, type Ingested } from "../lib/pipeline";
import { keywordsForRound, nicheFor, type Settings } from "../lib/settings";
import { collectShopee, shopeeEnabled } from "./collectors/shopee";
import { CaptchaError, collectMercadoLivre, mlAffiliateLinks, mlEnabled } from "./collectors/mercadolivre";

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
  for (const [niche, kw] of keywordsForRound(cfg.nicheKeywords, round, SHOPEE_KEYWORDS_PER_RUN)) {
    try {
      for (const o of await collectShopee(kw, 15, niche)) {
        const r = await ingest(o, cfg.minScore); if (r?.status === "approved") approved.push(r);
      }
    } catch (e) { log("shopee", kw, e); await alert(`Shopee falhou (${kw}): ${(e as Error).message}`); }
  }
  return approved;
}

/** Mercado Livre: robô com a sessão logada; devolve as aprovadas já com link de afiliado */
export async function collectMl(cfg: Settings): Promise<{ approved: Ingested[]; captcha: boolean }> {
  const approved: Ingested[] = [];
  try {
    const mlOffers = await collectMercadoLivre(8);
    const passed: Ingested[] = [];
    for (const o of mlOffers) {
      o.category ??= nicheFor(o.title, cfg.nicheKeywords);
      const r = await ingest(o, cfg.minScore); if (r?.status === "approved") passed.push(r);
    }
    const links = await mlAffiliateLinks(passed.map((p) => p.raw.url));
    for (const p of passed) {
      const aff = links[p.raw.url];
      if (!aff) { await alert(`ML: não gerou link de afiliado para ${p.raw.title}`); continue; }
      p.raw.affiliateUrl = aff;
      await db.from("products").update({ affiliate_url: aff }).eq("id", p.product.id);
      approved.push(p);
    }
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
