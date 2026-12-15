/**
 * "Ofertas do dia" da Amazon lidas no PC (worker/ml-buscas.ts): escolha dos produtos e horário das leituras.
 * Ritmo aprovado pelo Rafael: 3 leituras por dia, no máximo 8 produtos novos por leitura.
 */

export interface AmazonDeal {
  asin: string;
  title: string;
  price?: number;
  listPrice?: number;
  pctOff?: number;
  prime: boolean;
}

export const DEALS_MAX = 8;
export const DEALS_MIN_PCT = 30;
export const DEALS_MIN_PRICE = 25;
/** Horas (São Paulo) em que a leitura pode rodar; cada janela dura 1 h e roda 1 vez só */
export const DEALS_HOURS = [9, 14, 19];

const BRL = /R\$\s*(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/;
const toNum = (m: RegExpMatchArray | null) =>
  m ? Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2].padEnd(2, "0")) / 100 : 0) : undefined;

/** Lê o texto de um card das ofertas: "35% off", "Oferta Exclusiva Prime", "R$ 99,90", "De: R$ 149,90" */
export function parseDealCard(asin: string, title: string, text: string): AmazonDeal {
  const t = text.replace(/\s+/g, " ");
  const list = toNum(t.match(new RegExp(`(?:De|Preço anterior|Preço normal)\\s*:?\\s*${BRL.source}`, "i")));
  // preço atual: o 1º "R$" que não é o "De: R$"
  const noList = t.replace(new RegExp(`(?:De|Preço anterior|Preço normal)\\s*:?\\s*${BRL.source}`, "gi"), " ");
  const price = toNum(noList.match(BRL));
  let pctOff = Number(t.match(/(\d{1,2})\s*%\s*(?:off|de desconto)/i)?.[1]) || undefined;
  if (!pctOff && price && list && list > price) pctOff = Math.round((1 - price / list) * 100);
  return { asin, title: title.trim(), price, listPrice: list && price && list > price ? list : undefined, pctOff, prime: /Exclusiva\s+Prime/i.test(t) };
}

const ALCOOL = /\b(whisky|whiskey|u[ií]sque|vodka|vinhos?|espumantes?|champagne|cervejas?|chopp?|gin|licor(es)?|cacha[cç]a|rum|tequila|conhaque|baileys|aperitivo|saqu[eê]|sake)(?![\wÀ-ú])/i;
export const isAlcohol = (title: string) => ALCOOL.test(title);

/** Escolhe até 8: ≥ 30% off, ≥ R$ 25, sem Prime exclusivo, sem bebida alcoólica, sem repetidos recentes */
export function pickDeals(deals: AmazonDeal[], recent: Set<string>, max = DEALS_MAX): AmazonDeal[] {
  const seen = new Set<string>();
  return deals
    .filter((d) => {
      if (!/^[A-Z0-9]{10}$/.test(d.asin) || seen.has(d.asin)) return false;
      seen.add(d.asin);
      return !recent.has(d.asin) && !d.prime && !!d.title && !isAlcohol(d.title)
        && (d.pctOff ?? 0) >= DEALS_MIN_PCT && (d.price ?? 0) >= DEALS_MIN_PRICE;
    })
    .sort((a, b) => (b.pctOff ?? 0) - (a.pctOff ?? 0))
    .slice(0, max);
}

/** Janela atual ("2026-12-15@9") se agora for 9h, 14h ou 19h em São Paulo; senão null */
export function dealsWindow(now = new Date()): string | null {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(now).map((x) => [x.type, x.value]));
  const h = Number(p.hour);
  return DEALS_HOURS.includes(h) ? `${p.year}-${p.month}-${p.day}@${h}` : null;
}

export interface DealCard { href: string; title: string; text: string }
const ASIN_IN_URL = /\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/i;
const JUNK_TITLE = /^(Ver avalia|Mais \d|\(\d)/i;

/**
 * Junta os vários links de um mesmo produto na página /deals (foto, preço, avaliações...):
 * o texto com "R$" é o do preço; o título vem do link da foto ou, se faltar, da linha mais longa do card.
 */
export function dealsFromCards(cards: DealCard[]): AmazonDeal[] {
  const by = new Map<string, DealCard[]>();
  for (const c of cards) {
    const asin = c.href.match(ASIN_IN_URL)?.[1]?.toUpperCase();
    if (asin) by.set(asin, [...(by.get(asin) ?? []), c]);
  }
  const out: AmazonDeal[] = [];
  for (const [asin, list] of by) {
    const main = list.find((c) => /R\$/.test(c.text));
    if (!main) continue; // card ainda não carregado (sem preço)
    const titles = list.map((c) => c.title.trim()).filter((t) => t && !JUNK_TITLE.test(t));
    const lines = main.text.split("\n").map((l) => l.trim()).filter((l) => l && !/R\$|%|^De:|^Oferta|^,$|^\d+$/i.test(l));
    const title = [...titles, ...lines].sort((a, b) => b.length - a.length)[0] ?? "";
    out.push(parseDealCard(asin, title.replace(/\s+/g, " ").replace(/…$/, "").slice(0, 200), main.text));
  }
  return out;
}
