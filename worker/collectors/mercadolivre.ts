import fs from "node:fs";
import { chromium, type BrowserContext } from "playwright";
import type { RawOffer } from "../../lib/db";

/**
 * Mercado Livre não tem API pública de afiliado.
 * Este robô usa a SUA sessão logada (ml-session.json, gerada com `npm run ml:login`):
 *  1) lê a página de ofertas do dia
 *  2) abre cada produto para pegar reputação do vendedor
 *  3) gera os links de afiliado no gerador oficial (etiqueta ML_TAG)
 * Ritmo baixo de propósito para não chamar atenção.
 */

const STATE = () => process.env.ML_STORAGE_STATE || "./ml-session.json";
export const mlEnabled = () => fs.existsSync(STATE());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (min: number, max: number) => sleep(min + Math.random() * (max - min));

export class CaptchaError extends Error {}

async function withContext<T>(fn: (ctx: BrowserContext) => Promise<T>): Promise<T> {
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ storageState: STATE(), locale: "pt-BR" });
    const out = await fn(ctx);
    await ctx.storageState({ path: STATE() }); // renova cookies
    return out;
  } finally { await browser.close(); }
}

function checkCaptcha(url: string) {
  if (/captcha|web-risk|login\/identification/.test(url)) throw new CaptchaError("ML pediu captcha/login: " + url);
}

const toNumber = (s?: string | null) => (s ? Number(s.replace(/[^\d,]/g, "").replace(",", ".")) : NaN);

export async function collectMercadoLivre(limit = 10): Promise<RawOffer[]> {
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    await page.goto("https://www.mercadolivre.com.br/ofertas", { waitUntil: "domcontentloaded" });
    checkCaptcha(page.url());
    await jitter(2000, 4000);

    const cards = await page.$$eval("a[href*='MLB']", (as) =>
      as.map((a) => {
        const card = a.closest("li, div[class*='card'], div[class*='item']") || a;
        const text = (card as HTMLElement).innerText || "";
        const prices = [...card.querySelectorAll(".andes-money-amount__fraction")].map((e) => e.textContent);
        return {
          href: (a as HTMLAnchorElement).href.split("#")[0],
          title: card.querySelector("h2,h3,[class*='title']")?.textContent?.trim() || a.textContent?.trim() || "",
          img: (card.querySelector("img") as HTMLImageElement | null)?.src,
          prices,
          official: /loja oficial/i.test(text),
        };
      })
    );

    const seen = new Set<string>();
    const picked = cards.filter((c) => {
      const id = c.href.match(/MLB-?\d+/)?.[0];
      if (!id || seen.has(id) || !c.title || c.prices.length === 0) return false;
      seen.add(id); return true;
    }).slice(0, limit);

    const offers: RawOffer[] = [];
    for (const c of picked) {
      await jitter(3000, 7000);
      const p = await ctx.newPage();
      try {
        await p.goto(c.href, { waitUntil: "domcontentloaded" });
        checkCaptcha(p.url());
        const info = await p.evaluate(() => {
          const t = document.body.innerText;
          const sales = t.match(/\+?([\d.]+)\s*mil?\s*vendas?/i);
          const rating = document.querySelector("[class*='review'] [class*='rating-average'], .ui-pdp-review__rating")?.textContent;
          const seller = document.querySelector("[class*='seller-info'] [class*='title'], .ui-pdp-seller__link-trigger")?.textContent;
          return {
            seller: seller?.trim(),
            platinum: /MercadoLíder Platinum|MercadoLíder Gold/i.test(t),
            reputationGood: /Ótimo atendimento|Entrega no prazo/i.test(t),
            official: /Loja oficial/i.test(t),
            productSales: sales ? Number(sales[1].replace(".", "")) * (/mil/i.test(sales[0]) ? 1000 : 1) : undefined,
            productRating: rating ? Number(rating.replace(",", ".")) : undefined,
          };
        });
        const id = c.href.match(/MLB-?\d+/)![0].replace("-", "");
        const price = toNumber(c.prices[c.prices.length > 1 ? 1 : 0]);
        const list = c.prices.length > 1 ? toNumber(c.prices[0]) : undefined;
        offers.push({
          marketplace: "mercadolivre",
          externalId: id,
          title: c.title,
          imageUrl: c.img,
          url: c.href,
          price,
          listPrice: list && list > price ? list : undefined,
          seller: {
            externalId: info.seller || "desconhecido",
            name: info.seller,
            isOfficial: c.official || info.official,
            rating: info.platinum ? 4.9 : info.reputationGood ? 4.6 : undefined,
            sales: info.platinum ? 10000 : undefined,
          },
          productRating: info.productRating,
          productSales: info.productSales,
        });
      } finally { await p.close(); }
    }
    return offers;
  });
}

/** Gera links de afiliado em lote pelo gerador oficial */
export async function mlAffiliateLinks(urls: string[]): Promise<Record<string, string>> {
  if (!urls.length) return {};
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    await page.goto("https://www.mercadolivre.com.br/afiliados/linkbuilder", { waitUntil: "networkidle" });
    checkCaptcha(page.url());
    await page.locator("textarea").first().fill(urls.join("\n"));
    await jitter(800, 1600);
    await page.getByRole("button", { name: /gerar/i }).click();
    await page.waitForTimeout(4000);
    // Links gerados aparecem como inputs/textos com mercadolivre.com/sec/
    const generated: string[] = await page.$$eval("input, textarea, a, span", (els) =>
      els.map((e) => (e as HTMLInputElement).value || e.textContent || "")
         .map((s) => s.trim())
         .filter((s) => /^https:\/\/mercadolivre\.com\/sec\//.test(s)));
    const out: Record<string, string> = {};
    urls.forEach((u, i) => { if (generated[i]) out[u] = generated[i]; });
    return out;
  });
}
