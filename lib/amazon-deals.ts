import { insertBeforeLink } from "./product-coupon";
import { brl } from "./text";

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

// preço cheio só com "De:" (ou "Preço anterior/normal"); "12x de R$ 8,32" não é preço cheio
const LIST = new RegExp(`(?:\\bDe:|Preço (?:anterior|normal):?)\\s*${BRL.source}`, "i");
const LIST_ALL = new RegExp(LIST.source, "gi");
/**
 * "Até 40% off" (desconto de alguns itens só) e "R$ 19,90 - R$ 89,90" (faixa de preço): o card não diz o preço real.
 * "Economize até 10% com Programe e Poupe" não é desconto vago: só conta "Até X%" seguido de "off" ou "de desconto".
 */
const VAGUE = new RegExp(`\\bAté\\s*\\d{1,2}\\s*%\\s*(?:off|de desconto)\\b|${BRL.source}\\s*[-–]\\s*${BRL.source}`, "i");

const BRL_ALL = new RegExp(BRL.source, "g");
// preços que não são o do produto: parcela, economia, cupom, frete
const NOT_MAIN = new RegExp(`(?:\\d+\\s*x\\s*(?:de\\s*)?|(?:economize|cupom(?: de)?|frete(?: de)?|desconto de)\\s*)${BRL.source}`, "gi");

const PRIME_DEAL = /\b(?:Exclusiv[oa]|Oferta)\s+Prime\b(?!\s*(?:Video|Reading|Gaming))/i;

/**
 * Lê o texto de um card das ofertas: "35% off", "Oferta Exclusiva Prime", "R$ 99,90", "De: R$ 149,90".
 * Card vago ("Até X% off" ou faixa de preço) volta sem preço e sem % (fica de fora).
 */
export function parseDealCard(asin: string, title: string, text: string): AmazonDeal {
  // "R$242\n,\n99" (preço partido em linhas na página) vira "R$242,99"
  const t = text.replace(/\s+/g, " ").replace(/(R\$\s*\d[\d.]*) , (\d{2})\b/g, "$1,$2");
  // Prime: só a frase "Oferta Exclusiva Prime", "Exclusivo Prime" ou "Oferta Prime" (procura fora do título).
  // "Oferta Prime Day" conta (só vale para assinante). "Entrega GRÁTIS para membros Prime", o selo "prime",
  // "Prime Video", "Prime Reading" e "Prime Gaming" NÃO são preço exclusivo Prime.
  const tt = title.trim().replace(/\s+/g, " ");
  const prime = PRIME_DEAL.test(tt ? t.split(tt).join(" ") : t);
  if (VAGUE.test(t)) return { asin, title: title.trim(), prime };
  const list = toNum(t.match(LIST));
  // card que junta mais de um produto: dois preços principais diferentes (fora do "De:", das parcelas
  // "12x de R$" e do "Economize/cupom R$"). Não escolhe um: o card fica de fora.
  const mains = new Set([...t.replace(LIST_ALL, " ").replace(NOT_MAIN, " ").matchAll(BRL_ALL)].map((m) => toNum(m)).filter((v) => v !== list));
  if (mains.size > 1) return { asin, title: title.trim(), prime };
  // preço atual: o 1º "R$" que não é o "De: R$"
  const price = toNum(t.replace(LIST_ALL, " ").match(BRL));
  let pctOff = Number(t.match(/(\d{1,2})\s*%\s*(?:off|de desconto)/i)?.[1]) || undefined;
  if (!pctOff && price && list && list > price) pctOff = Math.round((1 - price / list) * 100);
  return { asin, title: title.trim(), price, listPrice: list && price && list > price ? list : undefined, pctOff, prime };
}

// roupa (1ª palavra do título) nunca é bebida: "Camiseta Black Label", "Boné Heineken"
const ROUPA = /^(camisetas?|camisas?|bon[eé]s?)(?![\wÀ-ú])/i;
// recipiente (1ª palavra): "Balde de gelo para cerveja", "Copo gin tônica", "Copo Stanley 473ml" não são bebida,
// MAS "Balde Heineken com 6 long necks", "Copo Heineken Kit com 6 latas", "Caneca Chopp Brahma" são (ver CARA_DE_PACK)
const RECIPIENTE = /^(baldes?|copos?|porta|abridor(es)?|canecas?|garrafas? t[eé]rmicas?)(?![\wÀ-ú])/i;
// palavras genéricas: num recipiente não contam ("Copo para whisky", "Balde de gelo para cerveja")
const ALCOOL_GENERICO = /\b(whisky|whiskey|u[ií]sque|vodka|vinhos?|espumantes?|champagne|cervejas?|chopp?|gin|licor(es)?|cacha[cç]a|rum|tequila|conhaque|aperitivo|saqu[eê]|sake|drinks? prontos?)(?![\wÀ-ú])/i;
// marcas de bebida: contam sempre (menos em roupa)
const MARCAS = /\b(baileys|heineken|budweiser|brahma|skol|stella artois|amstel|spaten|eisenbahn|itaipava|michelob|beck['’]?s|original pilsen|antarctica original|smirnoff|absolut|c[iî]roc|johnnie walker|jack daniel['’]?s|chivas|ballantine['’]?s|jameson|glenlivet|old parr|buchanan['’]?s|red label|black label|j[aä]germeister|aperol|campari|bacardi|tanqueray|beefeater|gordon['’]?s|ype?i[oó]ca)(?![\wÀ-ú])/i;
// marcas que também são outra coisa (chuveiro Corona, capa Bombay, cadeira Petra, mochila Colorado...):
// só contam com cara de bebida (ml, litro, garrafa, lata, unidades, chopp).
// "5,5 L/min" é vazão de chuveiro, não litro de bebida; "Extra" sozinho não conta ("Chuveiro Corona Extra").
const MARCAS_CTX = /\b(corona|bombay|stella|antarctica|colorado|patagonia|petra|bohemia)\b/i;
const BEBIDA = /\b\d+(?:[.,]\d+)?\s*(?:ml|l|litros?)\b(?!\/)|\b(garrafas?|latas?|long ?necks?|cervejas?|sapphire|gin|pack com|unidades|chopp)\b/i;
// pack de bebida num título de recipiente: "6 latas", "long necks", "chopp", "unidades".
// "Porta Long Neck Térmico" e "Porta Lata" (singular, sem número) continuam acessório.
const CARA_DE_PACK = /\b(latas|long ?necks|chopp|unidades)\b|\b\d+\s*(?:latas?|long ?necks?|garrafas?)\b/i;
// "Long Neck" sozinho também é porta-garrafa: só conta com cerveja ou ml
const LONG_NECK = /\blong ?necks?\b/i;
const LONG_NECK_BEBIDA = /\bcervejas?\b|\b\d+\s*ml\b/i;
export const isAlcohol = (title: string) => {
  const t = title.trim();
  if (ROUPA.test(t)) return false;
  // recipiente: ml sozinho é a capacidade do copo ("Copo Stanley 473ml"); só é bebida com pack ou marca
  if (RECIPIENTE.test(t)) return CARA_DE_PACK.test(t) || MARCAS.test(t);
  return ALCOOL_GENERICO.test(t) || MARCAS.test(t) || (MARCAS_CTX.test(t) && BEBIDA.test(t)) || (LONG_NECK.test(t) && LONG_NECK_BEBIDA.test(t));
};

/** % de desconto calculado pelo preço cheio (o card pode arredondar ou exagerar) */
export const realPct = (d: AmazonDeal) => (d.price && d.listPrice ? Math.round((1 - d.price / d.listPrice) * 100) : 0);

/**
 * Escolhe até 8: ≥ 30% off no card E no cálculo pelo preço cheio, ≥ R$ 25, sem bebida alcoólica, sem repetidos
 * recentes. Oferta Prime entra (o post avisa: addPrimeToPost).
 */
export function pickDeals(deals: AmazonDeal[], recent: Set<string>, max = DEALS_MAX): AmazonDeal[] {
  const seen = new Set<string>();
  return deals
    .filter((d) => {
      if (!/^[A-Z0-9]{10}$/.test(d.asin) || seen.has(d.asin)) return false;
      seen.add(d.asin);
      return !recent.has(d.asin) && !!d.title && !isAlcohol(d.title) && !!d.listPrice
        && (d.pctOff ?? 0) >= DEALS_MIN_PCT && realPct(d) >= DEALS_MIN_PCT && (d.price ?? 0) >= DEALS_MIN_PRICE;
    })
    .sort((a, b) => (b.pctOff ?? 0) - (a.pctOff ?? 0))
    .slice(0, max);
}

/** Dados para o aviso Prime: o preço do card (lido no PC) e o da página (lido no Render, sem conta Prime) */
export interface PrimePrices {
  dealPrice?: number | null; // preço do card (de assinante)
  dealListPrice?: number | null; // preço cheio ("De:") do card
  pagePrice?: number | null; // preço da página (é o do post)
  pageListPrice?: number | null; // preço cheio da página
  createdAt?: string | Date | null; // quando o card foi lido (created_at do manual_links)
  now?: Date;
}
/** O preço do card só vale se o card for de poucas horas atrás (a oferta muda rápido) */
export const PRIME_CARD_MAX_HOURS = 6;

/**
 * Preço de assinante que pode ir no post, ou null (aviso genérico). Só mostra o preço do card quando:
 * é mais de 2% menor que o da página; é pelo menos metade do da página (senão é leitura errada);
 * o preço cheio do card e o da página (se os dois existirem) diferem no máximo 5% (senão o card é de outro
 * produto ou outra versão); e o card foi lido há no máximo 6 horas.
 */
export function primeMemberPrice(p: PrimePrices = {}): number | null {
  const { dealPrice, dealListPrice, pagePrice, pageListPrice } = p;
  if (!dealPrice || !pagePrice || !p.createdAt) return null;
  if (dealPrice >= pagePrice * 0.98 || dealPrice < pagePrice * 0.5) return null;
  if (dealListPrice && pageListPrice && Math.abs(dealListPrice - pageListPrice) > pageListPrice * 0.05) return null;
  const age = (p.now ?? new Date()).getTime() - new Date(p.createdAt).getTime();
  if (!Number.isFinite(age) || age < 0 || age > PRIME_CARD_MAX_HOURS * 3600_000) return null;
  return dealPrice;
}

/** Linhas do aviso de oferta Prime no post (tag = AMAZON_TAG do Rafael) */
export function primeLines(tag: string, prices?: PrimePrices): string[] {
  const member = primeMemberPrice(prices);
  return [
    member ? `⭐ *Assinante Amazon Prime paga ${brl(member)}*` : "⭐ *Preço exclusivo para assinantes Amazon Prime*",
    `Ainda não é Prime? Teste 30 dias grátis 👉 https://www.amazon.com.br/prime?tag=${encodeURIComponent(tag.trim())}`,
  ];
}

/** Põe o aviso Prime no post já pronto (antes da linha do link 👉); não repete se já tiver */
export function addPrimeToPost(post: string, tag: string, prices?: PrimePrices): string {
  if (/assinantes Amazon Prime|Assinante Amazon Prime/.test(post)) return post;
  return insertBeforeLink(post, primeLines(tag, prices));
}

/** Janela atual ("2026-12-15@9") se agora for 9h, 14h ou 19h em São Paulo; senão null */
export function dealsWindow(now = new Date()): string | null {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(now).map((x) => [x.type, x.value]));
  const h = Number(p.hour);
  return DEALS_HOURS.includes(h) ? `${p.year}-${p.month}-${p.day}@${h}` : null;
}

/** asins: ASINs de todos os links /dp/ dentro do card (para achar card que junta mais de um produto) */
export interface DealCard { href: string; title: string; text: string; asins?: string[] }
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
    // card com links de mais de um produto: não dá para saber de qual é o preço; fica de fora
    if (new Set((main.asins ?? []).map((a) => a.toUpperCase())).size > 1) continue;
    const titles = list.map((c) => c.title.trim()).filter((t) => t && !JUNK_TITLE.test(t));
    const lines = main.text.split("\n").map((l) => l.trim()).filter((l) => l && !/R\$|%|^De:|^Oferta|^Exclusiv[oa] Prime|^,$|^\d+$/i.test(l));
    const title = [...titles, ...lines].sort((a, b) => b.length - a.length)[0] ?? "";
    out.push(parseDealCard(asin, title.replace(/\s+/g, " ").replace(/…$/, "").slice(0, 200), main.text));
  }
  return out;
}
