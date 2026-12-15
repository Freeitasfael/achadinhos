import { chromium, type BrowserContext } from "playwright";
import type { RawOffer } from "../../lib/db";
import { dealsFromCards, type AmazonDeal, type DealCard } from "../../lib/amazon-deals";

/**
 * Amazon em modo "colar link": você cola o link no painel (/amazon), o worker lê a página do produto,
 * troca o link pelo seu (tag AMAZON_TAG) e manda para o mesmo antigolpe e fila dos outros marketplaces.
 * Sem API (a PA-API só libera depois de vendas), então é 1 produto por vez, devagar.
 */

export const amazonEnabled = () => !!process.env.AMAZON_TAG?.trim();

const ASIN_RE = /(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|\/exec\/obidos\/ASIN\/|\/o\/ASIN\/)([A-Z0-9]{10})(?:[/?#]|$)/i;

export function parseAsin(url: string): string | undefined {
  return url.match(ASIN_RE)?.[1]?.toUpperCase();
}

const isAmazonBr = (h: string) => h === "amazon.com.br" || h.endsWith(".amazon.com.br");

/** Aceita amazon.com.br, amzn.to e link.amazon (segue o redirecionamento). Devolve o ASIN. */
export async function resolveAsin(input: string): Promise<string> {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error("link inválido"); }
  const host = url.hostname.toLowerCase();
  if (host === "amzn.to" || host === "a.co" || host === "link.amazon" || host === "amzn.eu" || host === "amzlinks.in") {
    const res = await fetch(url, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0" } });
    const final = new URL(res.url);
    if (!isAmazonBr(final.hostname)) throw new Error(`link curto leva para fora da Amazon Brasil (${final.hostname})`);
    url = final;
  } else if (!isAmazonBr(host)) {
    throw new Error("só aceito links da amazon.com.br, amzn.to ou link.amazon");
  }
  const asin = parseAsin(url.pathname + "/");
  if (!asin) throw new Error("não achei o código do produto (ASIN) no link");
  return asin;
}

export function amazonAffiliateUrl(asin: string, tag = process.env.AMAZON_TAG ?? ""): string {
  tag = tag.trim();
  return `https://www.amazon.com.br/dp/${asin}?tag=${encodeURIComponent(tag)}`;
}

/** "R$ 1.234,56" → 1234.56 */
export function parseBRL(s?: string | null): number | undefined {
  const m = s?.replace(/\s/g, " ").match(/(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/);
  if (!m) return undefined;
  return Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2].padEnd(2, "0")) / 100 : 0);
}

export class AmazonBlockedError extends Error {}

/** Navegador com o mesmo jeito de um usuário comum (1 por coleta/busca) */
let amazonLock: Promise<unknown> = Promise.resolve();
const MAX_MS = 3 * 60_000;

/** 1 navegador da Amazon por vez (o servidor tem pouca memória) e no máximo 3 min: depois fecha à força */
async function withAmazon<T>(fn: (ctx: BrowserContext) => Promise<T>, keepCss = false): Promise<T> {
  const prev = amazonLock;
  let release!: () => void;
  amazonLock = new Promise<void>((r) => (release = r));
  await prev.catch(() => {});
  try { return await openAmazon(fn, keepCss); } finally { release(); }
}

async function openAmazon<T>(fn: (ctx: BrowserContext) => Promise<T>, keepCss: boolean): Promise<T> {
  // servidor gratuito tem pouca memória: sem /dev/shm, sem GPU
  const browser = await chromium.launch({ headless: true, args: ["--disable-blink-features=AutomationControlled", "--disable-dev-shm-usage", "--disable-gpu"] });
  const kill = setTimeout(() => { browser.close().catch(() => {}); }, MAX_MS);
  try {
    const ctx = await browser.newContext({ locale: "pt-BR", viewport: { width: 1366, height: 900 },
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" });
    // o empacotador do servidor põe __name(...) nas funções; dentro da página ela não existe
    await ctx.addInitScript("window.__name = (f) => f");
    // só o texto da página: imagem, vídeo, fonte e estilo não são baixados (a página fica bem mais leve)
    const skip = keepCss ? ["image", "media", "font"] : ["image", "media", "font", "stylesheet"];
    await ctx.route("**/*", (route) => (skip.includes(route.request().resourceType()) ? route.abort() : route.continue()));
    return await fn(ctx);
  } finally { clearTimeout(kill); await browser.close().catch(() => {}); }
}

export async function collectAmazon(input: string, niche?: string): Promise<RawOffer> {
  if (!amazonEnabled()) throw new Error("AMAZON_TAG não configurada no .env");
  const asin = await resolveAsin(input);
  return withAmazon((ctx) => readProduct(ctx, asin, niche));
}

const pause = (min: number, max: number) => new Promise((r) => setTimeout(r, min + Math.random() * (max - min)));

/**
 * "Ofertas do dia" (amazon.com.br/deals): 1 página, rolada algumas vezes com pausas. Roda no PC, 3 vezes por dia.
 * Só lê a lista (não abre produto): o Render abre cada escolhido depois, 1 a cada 2 min.
 * onRaw: só para teste (recebe o texto bruto dos cards).
 */
export async function amazonDeals(onRaw?: (cards: DealCard[]) => void): Promise<AmazonDeal[]> {
  if (!amazonEnabled()) throw new Error("AMAZON_TAG não configurada");
  return withAmazon(async (ctx) => {
    const page = await ctx.newPage();
    await page.goto("https://www.amazon.com.br/deals", { waitUntil: "domcontentloaded", timeout: 45000 });
    await pause(5000, 7000);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 2500); await pause(1500, 2500); }
    const r = await page.evaluate(() => {
      const captcha = !!document.querySelector("form[action*='validateCaptcha']") || /digite os caracteres que você vê/i.test(document.body.innerText);
      const cards = [...document.querySelectorAll("a[href*='/dp/']")].map((a) => {
        const card = a.closest("[data-testid], div[class*='card'], li") as HTMLElement | null;
        const href = (a as HTMLAnchorElement).href;
        // título: texto do link ou "alt" da foto (cada produto tem vários links; dealsFromCards junta)
        const title = (a.textContent || "").trim() || a.querySelector("img")?.getAttribute("alt") || "";
        // ASINs de todos os links do card: se forem de produtos diferentes, o card junta mais de um e é recusado
        const asins = card ? [...card.querySelectorAll("a[href*='/dp/']")]
          .map((x) => (x as HTMLAnchorElement).href.match(/\/dp\/([A-Z0-9]{10})/i)?.[1] || "").filter(Boolean) : [];
        return { href, title, text: card?.innerText || a.textContent || "", asins };
      });
      return { captcha, cards };
    });
    if (r.captcha) throw new AmazonBlockedError("a Amazon pediu captcha nas ofertas do dia");
    onRaw?.(r.cards);
    return dealsFromCards(r.cards);
  }, true);
}

/**
 * Busca na Amazon (tela Buscar produtos e pedidos do grupo). A lista não mostra o vendedor,
 * então abre só os primeiros produtos que combinam (devagar) para o antigolpe ter vendedor, nota e preço.
 */
export async function searchAmazon(query: string, opts: { max?: number; min?: number; maxPrice?: number; matches?: (title: string) => boolean } = {}): Promise<RawOffer[]> {
  if (!amazonEnabled()) throw new Error("AMAZON_TAG não configurada");
  return withAmazon(async (ctx) => {
    const page = await ctx.newPage();
    await page.goto(`https://www.amazon.com.br/s?k=${encodeURIComponent(query)}`, { waitUntil: "domcontentloaded", timeout: 45000 });
    const list = await page.evaluate(() => {
      const captcha = !!document.querySelector("form[action*='validateCaptcha']");
      const items = [...document.querySelectorAll("[data-component-type='s-search-result'][data-asin]")].map((el) => {
        const t = (el as HTMLElement).innerText;
        return {
          asin: el.getAttribute("data-asin") || "",
          title: el.querySelector("h2")?.textContent?.trim() || "",
          price: el.querySelector(".a-price:not(.a-text-price) .a-offscreen")?.textContent || "",
          sponsored: /Patrocinado/i.test(t.slice(0, 200)),
        };
      });
      return { captcha, items };
    });
    if (list.captcha) throw new AmazonBlockedError("a Amazon pediu captcha; tente de novo mais tarde");
    const picks = list.items
      .filter((i) => /^[A-Z0-9]{10}$/.test(i.asin) && i.title && !i.sponsored && (!opts.matches || opts.matches(i.title)))
      .filter((i) => { const p = parseBRL(i.price); return !!p && (!opts.min || p >= opts.min) && (!opts.maxPrice || p <= opts.maxPrice); })
      .slice(0, opts.max ?? 6);
    const out: RawOffer[] = [];
    for (const i of picks) {
      await pause(2500, 4500);
      try { out.push(await readProduct(ctx, i.asin)); } catch (e) {
        if (e instanceof AmazonBlockedError) break; // para na hora: não insiste
      }
    }
    return out;
  });
}

async function readProduct(ctx: BrowserContext, asin: string, niche?: string): Promise<RawOffer> {
  const url = `https://www.amazon.com.br/dp/${asin}`;
  const page = await ctx.newPage();
  try {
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
  } finally { await page.close().catch(() => {}); }
}
