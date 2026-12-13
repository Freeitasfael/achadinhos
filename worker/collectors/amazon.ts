import { chromium } from "playwright";
import type { RawOffer } from "../../lib/db";

/**
 * Amazon em modo "colar link": você cola o link no painel (/amazon), o worker lê a página do produto,
 * troca o link pelo seu (tag AMAZON_TAG) e manda para o mesmo antigolpe e fila dos outros marketplaces.
 * Sem API (a PA-API só libera depois de vendas), então é 1 produto por vez, devagar.
 */

export const amazonEnabled = () => !!process.env.AMAZON_TAG;

const ASIN_RE = /(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|\/exec\/obidos\/ASIN\/|\/o\/ASIN\/)([A-Z0-9]{10})(?:[/?#]|$)/i;

export function parseAsin(url: string): string | undefined {
  return url.match(ASIN_RE)?.[1]?.toUpperCase();
}

const isAmazonBr = (h: string) => h === "amazon.com.br" || h.endsWith(".amazon.com.br");

/** Aceita amazon.com.br e amzn.to (segue o redirecionamento). Devolve o ASIN. */
export async function resolveAsin(input: string): Promise<string> {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error("link inválido"); }
  const host = url.hostname.toLowerCase();
  if (host === "amzn.to" || host === "a.co") {
    const res = await fetch(url, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0" } });
    const final = new URL(res.url);
    if (!isAmazonBr(final.hostname)) throw new Error(`link curto leva para fora da Amazon Brasil (${final.hostname})`);
    url = final;
  } else if (!isAmazonBr(host)) {
    throw new Error("só aceito links da amazon.com.br ou amzn.to");
  }
  const asin = parseAsin(url.pathname + "/");
  if (!asin) throw new Error("não achei o código do produto (ASIN) no link");
  return asin;
}

export function amazonAffiliateUrl(asin: string, tag = process.env.AMAZON_TAG!): string {
  return `https://www.amazon.com.br/dp/${asin}?tag=${encodeURIComponent(tag)}`;
}

/** "R$ 1.234,56" → 1234.56 */
export function parseBRL(s?: string | null): number | undefined {
  const m = s?.replace(/\s/g, " ").match(/(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/);
  if (!m) return undefined;
  return Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2].padEnd(2, "0")) / 100 : 0);
}

export class AmazonBlockedError extends Error {}

export async function collectAmazon(input: string, niche?: string): Promise<RawOffer> {
  if (!amazonEnabled()) throw new Error("AMAZON_TAG não configurada no .env");
  const asin = await resolveAsin(input);
  const url = `https://www.amazon.com.br/dp/${asin}`;

  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ locale: "pt-BR", viewport: { width: 1366, height: 900 } });
    // o empacotador do servidor põe __name(...) nas funções; dentro da página ela não existe
    await ctx.addInitScript("window.__name = (f) => f");
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    const d = await page.evaluate(() => {
      const q = (s: string) => document.querySelector(s);
      const txt = (s: string) => q(s)?.textContent?.trim() || undefined;
      const t = document.body.innerText;
      const merchant = txt("#merchantInfoFeature_feature_div .offer-display-feature-text-message")
        || txt("#sellerProfileTriggerId") || txt("#merchant-info") || txt("#tabular-buybox");
      const img = q("#landingImage") as HTMLImageElement | null;
      return {
        captcha: !!q("form[action*='validateCaptcha']") || /digite os caracteres que você vê/i.test(t),
        title: txt("#productTitle"),
        price: txt("#corePrice_feature_div .a-price .a-offscreen") || txt("#corePriceDisplay_desktop_feature_div .a-price .a-offscreen")
          || txt("#apex_desktop .a-price .a-offscreen") || txt(".a-price .a-offscreen"),
        list: txt("#corePriceDisplay_desktop_feature_div .basisPrice .a-offscreen") || txt(".basisPrice .a-offscreen")
          || txt("#corePriceDisplay_desktop_feature_div .a-text-price .a-offscreen"),
        img: img?.getAttribute("data-old-hires") || img?.src,
        rating: (q("#acrPopover") as HTMLElement | null)?.title || txt("#acrPopover .a-icon-alt"),
        reviews: txt("#acrCustomerReviewText"),
        merchant,
        soldByAmazon: /Amazon\.com\.br/i.test(merchant || "") ||
          /Vendido por\s*Amazon\.com\.br|Enviado de e vendido por Amazon/i.test(t),
        unavailable: !!q("#outOfStock") || /Não disponível\.|Atualmente indisponível/i.test(txt("#availability") || ""),
      };
    });
    if (d.captcha) throw new AmazonBlockedError("a Amazon pediu captcha; tente de novo mais tarde");
    if (!d.title) throw new Error("não consegui ler o título do produto");
    if (d.unavailable) throw new Error("produto indisponível");
    const price = parseBRL(d.price);
    if (!price) throw new Error("não consegui ler o preço (talvez só com outros vendedores)");
    const list = parseBRL(d.list);
    const rating = d.rating?.match(/([\d,]+)\s*de\s*5/)?.[1];
    const reviews = d.reviews ? Number(d.reviews.replace(/\D/g, "")) : undefined;
    const sellerName = d.soldByAmazon ? "Amazon.com.br" : d.merchant?.replace(/^.*Vendido por\s*/i, "").slice(0, 80);

    return {
      marketplace: "amazon",
      externalId: asin,
      title: d.title,
      imageUrl: d.img,
      url,
      affiliateUrl: amazonAffiliateUrl(asin),
      price,
      listPrice: list && list > price ? list : undefined,
      category: niche || undefined,
      seller: {
        externalId: sellerName || "desconhecido",
        name: sellerName,
        isOfficial: d.soldByAmazon,
      },
      productRating: rating ? Number(rating.replace(",", ".")) : undefined,
      // nº de avaliações como indicador de volume (a Amazon não mostra vendas)
      productSales: reviews,
    };
  } finally { await browser.close(); }
}
