import fs from "node:fs";
import { chromium, type BrowserContext } from "playwright";
import type { RawOffer } from "../../lib/db";
import { fold } from "../../lib/text";
import { titleWords } from "../../lib/dedupe";

/**
 * Mercado Livre não tem API pública de afiliado.
 * Este robô usa a SUA sessão logada (ml-session.json, gerada com `npm run ml:login`):
 *  1) lê a página de ofertas do dia (cards "poly-card": título, preço, preço antigo, vendedor, nota, vendas)
 *  2) para vendedor que não é loja oficial, tenta abrir o produto para ler a reputação (MercadoLíder)
 *  3) gera os links de afiliado no gerador oficial (etiqueta ML_TAG)
 * Ritmo baixo de propósito para não chamar atenção.
 */

const STATE = () => process.env.ML_STORAGE_STATE || "./ml-session.json";

/**
 * Render: a sessão vem como Secret File (/etc/secrets/ml-session.json), que é só leitura.
 * Copia para STATE() no início, onde o robô pode renovar os cookies.
 */
export function prepareMlSession(source = process.env.ML_SESSION_SECRET_FILE || "/etc/secrets/ml-session.json") {
  try {
    if (!fs.existsSync(source) || fs.statSync(source).size < 10) return false;
    const target = STATE();
    if (fs.existsSync(target) && fs.statSync(target).size > 10 && fs.statSync(target).mtimeMs >= fs.statSync(source).mtimeMs) return false;
    fs.copyFileSync(source, target);
    return true;
  } catch { return false; }
}
/** sessão existe e não está vazia (o docker cria arquivo vazio com `touch`) */
export const mlEnabled = () => {
  try { const s = fs.statSync(STATE()); return s.isFile() && s.size > 10; } catch { return false; }
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (min: number, max: number) => sleep(min + Math.random() * (max - min));

export class CaptchaError extends Error {}

async function withContext<T>(fn: (ctx: BrowserContext) => Promise<T>): Promise<T> {
  // O ML bloqueia o "headless shell" padrão do Playwright ("Hubo un error accediendo a esta pagina").
  // Chromium completo no headless novo, sem a flag de automação e com user-agent de Chrome normal passa.
  const browser = await chromium.launch({
    headless: true, channel: "chromium",
    ignoreDefaultArgs: ["--enable-automation"], args: ["--disable-blink-features=AutomationControlled"],
  });
  try {
    const probe = await browser.newPage();
    const userAgent = (await probe.evaluate(() => navigator.userAgent)).replace("HeadlessChrome", "Chrome");
    await probe.close();
    const ctx = await browser.newContext({ userAgent, storageState: STATE(), locale: "pt-BR", viewport: { width: 1366, height: 900 } });
    const out = await fn(ctx);
    await ctx.storageState({ path: STATE() }); // renova cookies
    return out;
  } finally { await browser.close(); }
}

function checkCaptcha(url: string) {
  if (/captcha|web-risk|login\/identification|\/jms\/.*\/lgz\/login/.test(url)) throw new CaptchaError("ML pediu captcha/login: " + url);
}

/** "719 reais com 10 centavos" → 719.1 ; "Antes: 1.049 reais" → 1049 */
export function parseReais(label?: string | null): number | undefined {
  const m = label?.match(/([\d.]+)\s*reais(?:\s*com\s*(\d+)\s*centavos?)?/i);
  if (!m) return undefined;
  return Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2]) / 100 : 0);
}

/** "Mais de 100mil produtos vendidos" / "+500 vendidos" → 100000 / 500 */
/** "Classificação 4,8 de 5 estrelas" ou "4.8 | +10mil vendidos" → 4.8 */
export function parseRating(text?: string | null): number | undefined {
  const m = text?.match(/Classifica\S*\s+(?:de\s+)?(\d(?:[.,]\d+)?)\s+de\s+5/i) ?? text?.match(/(?:^|\s)([1-5][.,]\d)\s*(?:\||\(|estrelas)/i);
  const n = m ? Number(m[1].replace(",", ".")) : NaN;
  return n > 0 && n <= 5 ? n : undefined;
}

export function parseSold(text?: string | null): number | undefined {
  const m = text?.match(/(\d+(?:[.,]\d+)?)\s*(mil)?\s*(?:produtos\s+)?vendid/i);
  if (!m) return undefined;
  return Math.round(Number(m[1].replace(",", ".")) * (m[2] ? 1000 : 1));
}

/** id do anúncio: /p/MLB55034955 (catálogo) ou MLB-123456 (anúncio) */
export function mlId(href: string): string | undefined {
  return href.match(/\/p\/(MLB\d+)/)?.[1] ?? href.match(/MLB-?(\d+)/)?.[0].replace("-", "");
}

/** Só páginas de produto do ML (descarta anúncio patrocinado e links de rastreio) */
export function isProductUrl(href: string): boolean {
  try {
    const u = new URL(href);
    return (u.hostname === "www.mercadolivre.com.br" || u.hostname === "produto.mercadolivre.com.br") &&
      !/mclics|\/clicks\//.test(u.pathname) && (/\/p\/MLB\d+/.test(u.pathname) || /MLB-?\d+/.test(u.pathname));
  } catch { return false; }
}

/** URL limpa do produto (sem rastreio), mantendo o filtro do deal para não perder o preço da oferta */
export function cleanMlUrl(href: string): string {
  const u = new URL(href);
  const deal = u.searchParams.get("pdp_filters");
  return `${u.origin}${u.pathname}${deal ? `?pdp_filters=${encodeURIComponent(deal)}` : ""}`;
}

interface Card {
  href: string; title: string; img?: string; seller?: string; official: boolean;
  priceLabel?: string; prevLabel?: string; a11y: string; ship: string;
  /** números MLB que aparecem no quadro (o do anúncio costuma estar no botão de favoritar/carrinho) */
  ids: string[];
}

/** id do anúncio achado no quadro, por produto (para pedir a % de comissão de link "Ofertas do dia") */
const itemHint = new Map<string, string>();

/** dos números MLB do quadro, o que não é o do catálogo; só se houver exatamente um */
export function itemIdFromCard(ids: string[], catalogId?: string): string | undefined {
  const c = [...new Set(ids.map((i) => i.replace("-", "")))].filter((i) => i !== catalogId && /^MLB\d{9,}$/.test(i));
  return c.length === 1 ? c[0] : undefined;
}

/** Lê os cards "poly-card" da página (ofertas do dia e resultado de busca usam o mesmo componente) */
async function readCards(page: import("playwright").Page): Promise<Card[]> {
  await page.waitForSelector(".poly-card", { timeout: 20000 }).catch(() => {});
  await jitter(2000, 4000);
  return page.$$eval(".poly-card", (els) =>
    els.map((card) => {
      const a = card.querySelector<HTMLAnchorElement>("a.poly-component__title, h3 a, a[href*='MLB']");
      const sellerEl = card.querySelector(".poly-component__seller");
      return {
        href: a?.href || "",
        title: a?.textContent?.trim() || "",
        img: card.querySelector<HTMLImageElement>("img.poly-component__picture, img")?.src,
        seller: sellerEl?.textContent?.replace(/^s*Pors+/i, "").trim() || undefined,
        official: !!sellerEl?.querySelector("[aria-label*='oficial' i]") || /loja oficial/i.test(sellerEl?.textContent || ""),
        priceLabel: card.querySelector(".poly-price__current .andes-money-amount")?.getAttribute("aria-label") || undefined,
        prevLabel: card.querySelector(".andes-money-amount--previous")?.getAttribute("aria-label") || undefined,
        ids: card.outerHTML.match(/MLB-?\d{8,}/g) || [],
        a11y: [...card.querySelectorAll(".andes-visually-hidden, .poly-component__review-compacted")]
          .map((e) => e.textContent || "").join(" "),
        // frete: texto do bloco de envio + rótulos (o selo FULL é um ícone com aria-label)
        // o ML trocou o nome do bloco ("poly-component__shipping-v2" em 12/2026): pega qualquer versão
        ship: [[...card.querySelectorAll("[class*='poly-component__shipping'], [class*='poly-shipping']")].map((e) => e.textContent || "").join(" "),
          // "Frete grátis" / "Chegará grátis amanhã" aparecem em linhas soltas do card, conforme o layout
          ...(card.textContent?.match(/(frete|chegar[áa]|envio|entrega)[^.]{0,30}gr[áa]tis|gr[áa]tis[^.]{0,20}(frete|envio)/gi) || []),
          ...[...card.querySelectorAll("[class*='poly-component__shipping'] [aria-label], [class*='poly-component__shipped-from'] [aria-label], [aria-label*='full' i]")]
            .map((e) => e.getAttribute("aria-label") || "")].join(" "),
      };
    })
  );
}

/** Card → RawOffer (sem anúncio patrocinado, sem repetidos, só com título e preço) */
function cardsToOffers(cards: Card[], limit: number, keep: (c: Card) => boolean = () => true): RawOffer[] {
  const seen = new Set<string>();
  return cards.filter((c) => {
    if (!isProductUrl(c.href)) return false; // anúncios patrocinados usam link de rastreio (click1…/mclics)
    const id = mlId(c.href);
    if (!id || seen.has(id) || !c.title || !c.priceLabel || !keep(c)) return false;
    seen.add(id); return true;
  }).slice(0, limit).map((c) => {
    const price = parseReais(c.priceLabel)!;
    const list = parseReais(c.prevLabel);
    const hint = itemIdFromCard(c.ids, mlId(c.href));
    if (hint) itemHint.set(mlId(c.href)!, hint);
    return {
      marketplace: "mercadolivre",
      externalId: mlId(c.href)!,
      title: c.title,
      imageUrl: c.img,
      url: cleanMlUrl(c.href),
      price,
      listPrice: list && list > price ? list : undefined,
      seller: { externalId: c.seller || "desconhecido", name: c.seller, isOfficial: c.official, level: c.official ? "oficial" : undefined },
      productRating: parseRating(c.a11y),
      productSales: parseSold(c.a11y),
      freeShipping: /gr[aá]tis/i.test(c.ship) || undefined,
      full: /\bfull\b/i.test(c.ship) || undefined,
    } satisfies RawOffer;
  });
}

/** Quantos produtos com desconto cada busca por palavra-chave traz para a coleta */
export const ML_PER_KEYWORD = 3;

/** títulos quase iguais (≥ 50% das palavras em comum): "Capa Capinha + Película Galaxy" × "Kit Capa Capinha Película Galaxy" */
export function similarTitles(a: string, b: string): boolean {
  const words = (t: string) => new Set(mlSearchSlug(t).split("-").filter((w) => w.length > 2));
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return false;
  let common = 0; for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size) >= 0.5;
}

/**
 * Coleta do ML numa só abertura do navegador:
 *  - ofertas do dia, página `pageNo` (rodízio, para variar);
 *  - `keywords` ([nicho, palavra]): busca por relevância e fica só com produto COM desconto (preço riscado).
 * `skip` descarta produtos já avaliados ANTES de abrir a página do vendedor (economiza visitas ao ML).
 */
export async function collectMercadoLivre(
  limit = 8, pageNo = 1, skip?: (offers: RawOffer[]) => Promise<Set<string>>, keywords: [string, string][] = [],
): Promise<RawOffer[]> {
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    const known = async (list: RawOffer[]) => {
      if (!skip) return list;
      const k = await skip(list); return list.filter((o) => !k.has(o.externalId));
    };
    await page.goto(`https://www.mercadolivre.com.br/ofertas${pageNo > 1 ? `?page=${pageNo}` : ""}`, { waitUntil: "domcontentloaded" });
    checkCaptcha(page.url());
    const offers = (await known(cardsToOffers(await readCards(page), 60))).slice(0, limit);
    const seen = new Set(offers.map((o) => o.externalId));

    for (const [niche, kw] of keywords) {
      const slug = mlSearchSlug(kw);
      if (!slug) continue;
      await jitter(4000, 9000);
      await page.goto(`https://lista.mercadolivre.com.br/${slug}_NoIndex_True`, { waitUntil: "domcontentloaded" });
      checkCaptcha(page.url());
      const found = cardsToOffers(await readCards(page), 50,
        (c) => !!c.prevLabel && titleMatches(c.title, kw) && !isAccessoryFor(c.title, kw))
        .filter((o) => o.listPrice && !seen.has(o.externalId));
      const picked: RawOffer[] = [];
      for (const o of await known(found)) {
        if (picked.length >= ML_PER_KEYWORD) break;
        if (picked.some((p) => similarTitles(p.title, o.title))) continue; // variedade dentro da mesma busca
        picked.push(o);
      }
      for (const o of picked) { o.category = niche; seen.add(o.externalId); offers.push(o); }
    }
    for (const offer of offers) if (!offer.seller.isOfficial) await enrichSeller(ctx, offer);
    await fillCommissions(ctx, offers);
    return offers;
  });
}

/** "Air Fryer 4L" → "air-fryer-4l" (formato da URL de busca do ML) */
export function mlSearchSlug(query: string): string {
  return fold(query)
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** todas as palavras da busca aparecem no título (evita acessório barato: busca "iphone 15" → capinha) */
export function titleMatches(title: string, query: string): boolean {
  const t = mlSearchSlug(title).split("-");
  return mlSearchSlug(query).split("-").filter(Boolean).every((w) => t.some((x) => x.startsWith(w)));
}

/** acessório do produto buscado: "Forma De Silicone Para Air Fryer", "Capa compatível com iPhone 15" */
export function isAccessoryFor(title: string, query: string): boolean {
  const t = " " + mlSearchSlug(title).replace(/-/g, " ") + " ";
  const q = mlSearchSlug(query).replace(/-/g, " ");
  const first = q.split(" ")[0];
  if ([`para ${first}`, `p/ ${first}`, `compativel com ${first}`, `compativel ${first}`, `acessorio`, `acessorios`]
    .some((p) => t.includes(" " + p))) return true;
  // título que começa com uma peça/acessório que não foi o que a pessoa buscou: "50 Forma Air Fryer", "Tapete Air Fryer"
  const head = titleWords(title)[0];
  const sing = head?.replace(/s$/, ""); // "cestos" → "cesto"
  return !!head && (ACCESSORY_HEADS.has(head) || ACCESSORY_HEADS.has(sing!)) && !q.split(" ").some((w) => w.replace(/s$/, "") === sing);
}
const ACCESSORY_HEADS = new Set(["cesto", "forma", "formas", "tapete", "botao", "capa", "capinha", "pelicula", "suporte", "cabo", "papel",
  "refil", "filtro", "protetor", "adesivo", "case", "pulseira", "tampa", "grade", "bandeja", "resistencia", "controle", "borracha", "vedacao"]);

/**
 * Busca no ML: pega os resultados mais relevantes (produtos de verdade), tira acessórios e ordena do menor para o maior preço. Lê a reputação dos vendedores que não são loja oficial.
 * Uma busca = 1 página de resultados + até `limit` páginas de produto (só vendedores não oficiais).
 */
/** Faixa de preço na busca do ML: "_PriceRange_100-500" (0 = sem limite daquele lado) */
export function mlPriceRange(min?: number, max?: number): string {
  if (!min && !max) return "";
  return `_PriceRange_${Math.floor(min || 0)}-${max ? Math.ceil(max) : 0}`;
}

export async function searchMercadoLivre(query: string, limit = 12, price: { min?: number; max?: number } = {}): Promise<RawOffer[]> {
  const slug = mlSearchSlug(query);
  if (!slug) return [];
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    // mesma 1 página de busca; com faixa de preço o próprio ML já filtra (não aumenta o número de acessos)
    await page.goto(`https://lista.mercadolivre.com.br/${slug}${mlPriceRange(price.min, price.max)}_NoIndex_True`, { waitUntil: "domcontentloaded" });
    checkCaptcha(page.url());
    const cards = await readCards(page);
    const offers = cardsToOffers(cards, 50, (c) => titleMatches(c.title, query) && !isAccessoryFor(c.title, query))
      .sort((a, b) => a.price - b.price).slice(0, limit);
    for (const offer of offers) if (!offer.seller.isOfficial) await enrichSeller(ctx, offer);
    await fillCommissions(ctx, offers);
    return offers;
  });
}

/** id do anúncio (não do catálogo): ?pdp_filters=item_id:MLB123 ou /MLB-123 fora de /p/ */
export function mlItemId(url: string): string | undefined {
  const f = decodeURIComponent(url).match(/item_id:(MLB\d+)/)?.[1];
  if (f) return f;
  try {
    const u = new URL(url);
    if (/\/p\/MLB\d+/.test(u.pathname)) return undefined;
    return u.pathname.match(/MLB-?(\d+)/)?.[1]?.replace(/^/, "MLB");
  } catch { return undefined; }
}

/**
 * % de comissão de quem ficou sem (loja oficial não tem a página aberta): 1 pedido pequeno por produto,
 * o mesmo que a página do produto faz para mostrar "GANHOS X%". Liberado pelo usuário em 10/12/2026.
 */
async function fillCommissions(ctx: BrowserContext, offers: RawOffer[]) {
  for (const o of offers) {
    if (o.commissionRate) continue;
    const id = mlItemId(o.url) ?? itemHint.get(o.externalId);
    if (!id) continue;
    await jitter(1500, 3500);
    try {
      const r = await ctx.request.get(`https://www.mercadolivre.com.br/affiliate-program/api/meliconnect/commissions?itemId=${id}`,
        { headers: { referer: o.url, accept: "application/json" }, timeout: 10000 });
      if (!r.ok()) continue;
      const pct = Number((await r.json())?.percentage);
      if (pct > 0 && pct <= 60) o.commissionRate = pct / 100;
    } catch { /* sem a %: usa a padrão */ }
  }
}

/** "GANHOS 5%" / "GANHOS EXTRA 12,5%" (barra de afiliado da página do produto) → 5 / 12.5 */
export function commissionPct(text?: string | null): number | undefined {
  const m = text?.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const n = m ? Number(m[1].replace(",", ".")) : NaN;
  return n > 0 && n <= 60 ? n : undefined;
}

/** Lê a reputação do vendedor (e a % de comissão) na página do produto. Se o ML bloquear, segue sem (o score fica mais baixo). */
async function enrichSeller(ctx: BrowserContext, offer: RawOffer) {
  await jitter(3000, 7000);
  const p = await ctx.newPage();
  // a % de comissão chega depois do carregamento: a própria página pede /meliconnect/commissions
  let apiPct: number | undefined;
  p.on("response", async (r) => {
    if (!/\/meliconnect\/commissions/.test(r.url()) || !r.ok()) return;
    try { const n = Number((await r.json())?.percentage); if (n > 0 && n <= 60) apiPct = n; } catch {}
  });
  try {
    await p.goto(offer.url, { waitUntil: "domcontentloaded" });
    checkCaptcha(p.url());
    await p.waitForSelector(".stripe-commission", { timeout: 5000 }).catch(() => {});
    const info = await p.evaluate(() => {
      const t = document.body.innerText;
      return {
        error: /Hubo un error|Houve um erro/i.test(t),
        seller: document.querySelector(".ui-pdp-seller__link-trigger, [class*='seller-info'] [class*='title']")?.textContent?.trim(),
        platinum: /MercadoL[íi]der Platinum/i.test(t),
        gold: /MercadoL[íi]der Gold/i.test(t),
        lider: /MercadoL[íi]der/i.test(t),
        good: /[ÓO]timo atendimento|Entrega no prazo|Entrega os produtos dentro do prazo/i.test(t),
        sales: t.match(/\+?\s*([\d.]+)\s*(mil)?\s*vendas?\b/i)?.slice(1, 3),
        // barra de afiliado no topo da página: "GANHOS 5%"
        commission: document.querySelector(".stripe-commission")?.textContent || undefined,
      };
    });
    if (info.error) return;
    const pct = apiPct ?? commissionPct(info.commission);
    if (pct) offer.commissionRate = pct / 100;
    if (info.seller) { offer.seller.name = info.seller.replace(/^Vendido por\s*/i, ""); offer.seller.externalId = offer.seller.name; }
    offer.seller.rating = info.platinum || info.gold ? 4.9 : info.lider || info.good ? 4.6 : undefined;
    offer.seller.level = info.platinum ? "platinum" : info.gold ? "gold" : info.lider ? "lider" : undefined;
    if (info.sales) offer.seller.sales = Number(info.sales[0].replace(/\./g, "")) * (info.sales[1] ? 1000 : 1);
    else if (info.platinum) offer.seller.sales = 10000;
  } catch (e) {
    if (e instanceof CaptchaError) throw e;
  } finally { await p.close(); }
}

/** Link de afiliado gerado pelo ML (formato "Link curto" do gerador): https://meli.la/XXXXXXX */
/** Cupons da página oficial do ML (só leitura: 1 acesso). Devolve as linhas de cada cartão. */
export async function mlCouponCards(): Promise<string[][]> {
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    await page.goto("https://www.mercadolivre.com.br/cupons", { waitUntil: "domcontentloaded" });
    checkCaptcha(page.url());
    await page.locator(".coupon-card").first().waitFor({ timeout: 20000 });
    await jitter(1500, 3000);
    return page.evaluate(() => [...document.querySelectorAll(".coupon-card")].map((c) => (c as HTMLElement).innerText.split("\n")));
  });
}

/**
 * Cupom aplicável na página de cada produto (bloco "ui-vpp-coupons"). Abre uma página por vez,
 * com pausa de 4 a 7 s entre elas (ritmo de pessoa). Produto sem cupom volta null.
 */
export async function mlProductCoupons(urls: string[]): Promise<Record<string, string | null>> {
  if (!urls.length) return {};
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    const out: Record<string, string | null> = {};
    for (const u of urls) {
      // página que não abre (internet, produto fora do ar) é pulada; captcha para tudo
      const ok = await page.goto(u, { waitUntil: "domcontentloaded" }).then(() => true).catch(() => false);
      checkCaptcha(page.url());
      if (!ok) { out[u] = null; continue; }
      const box = page.locator(".ui-vpp-coupons").first();
      out[u] = await box.waitFor({ timeout: 4000 }).then(() => box.innerText()).catch(() => null);
      await jitter(4000, 7000);
    }
    return out;
  });
}

export const ML_AFFILIATE_RE = /^https:\/\/meli\.la\/[A-Za-z0-9_-]+$/;

/**
 * Gera links de afiliado em lote pelo gerador oficial (/afiliados/linkbuilder).
 * O gerador devolve um 2º textarea com 1 link por linha, na mesma ordem das URLs.
 * Se a quantidade não bater, não devolve nada (evita link trocado entre produtos).
 */
export async function mlAffiliateLinks(urls: string[]): Promise<Record<string, string>> {
  if (!urls.length) return {};
  const tag = process.env.ML_TAG || "freeitasrafa";
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    await page.goto("https://www.mercadolivre.com.br/afiliados/linkbuilder", { waitUntil: "domcontentloaded" });
    checkCaptcha(page.url());
    const input = page.locator("textarea").first();
    await input.waitFor({ timeout: 20000 }).catch(() => {
      throw new CaptchaError("gerador de links não abriu (sessão expirada ou bloqueio): " + page.url());
    });

    // confere a etiqueta em uso antes de gerar
    const body = await page.evaluate(() => document.body.innerText);
    if (!new RegExp(`Etiqueta em uso:?\\s*${tag}`, "i").test(body.replace(/\s+/g, " ")) && !body.includes(tag)) {
      throw new Error(`etiqueta "${tag}" não está selecionada no gerador do ML`);
    }

    // o botão "Gerar" só habilita com digitação de verdade (fill não dispara o React)
    await input.click();
    await input.pressSequentially(urls.join("\n"), { delay: 4, timeout: 180_000 }); // 12 links longos passam de 30 s
    await jitter(800, 1600);
    await page.locator("button.links-form__button").click({ timeout: 10000 });

    const output = page.locator("textarea.andes-form-control__field").nth(1);
    await page.waitForFunction(
      () => /https:\/\/meli\.la\//.test([...document.querySelectorAll("textarea")].map((e) => e.value).join("\n")),
      null, { timeout: 20000 },
    );
    const lines = (await output.inputValue()).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    // contagem diferente = não dá para saber qual link é de qual produto → não usa nenhum
    if (lines.length !== urls.length) {
      throw new Error(`gerador devolveu ${lines.length} linhas para ${urls.length} URLs; nada foi usado`);
    }
    // mesma contagem: linha i ↔ URL i. Usa só as linhas que são link de afiliado válido.
    const out: Record<string, string> = {};
    urls.forEach((u, i) => {
      if (ML_AFFILIATE_RE.test(lines[i])) out[u] = lines[i];
      else console.warn(`ML: linha ${i + 1} do gerador não é link de afiliado: "${lines[i].slice(0, 160)}" (url: ${u})`);
    });
    return out;
  });
}
