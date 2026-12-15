/** Conversor de link (pedido de 15/12/2026): de que loja é o link colado */
export type ConvStore = "mercadolivre" | "shopee" | "amazon";

const HOSTS: [RegExp, ConvStore][] = [
  [/(^|\.)(mercadolivre\.com\.br|mercadolibre\.com|meli\.la|mlb\.am)$/, "mercadolivre"],
  [/(^|\.)(shopee\.com\.br|shp\.ee)$/, "shopee"],
  [/(^|\.)(amazon\.com\.br|amzn\.to|a\.co|link\.amazon|amzlinks\.in|amzn\.eu)$/, "amazon"],
];

export function storeOfLink(raw: string): ConvStore | null {
  let host: string;
  try { host = new URL(raw.trim()).hostname.toLowerCase(); } catch { return null; }
  return HOSTS.find(([re]) => re.test(host))?.[1] ?? null;
}

/** Os links de um texto colado (um por linha, ou no meio de uma mensagem), sem repetir, no máximo 10 */
export function linksIn(text: string): string[] {
  const out = (text.match(/https?:\/\/[^\s<>"']+/gi) || []).map((u) => u.replace(/[.,;:!?*_~)\]]+$/, ""));
  return [...new Set(out)].slice(0, 10);
}

/** Página do ML que é vitrine/perfil de outro afiliado (não é um produto): não dá para converter no mesmo produto */
export const isMlShowcase = (url: string) => /mercadolivre\.com\.br\/social\//i.test(url);

/**
 * Vitrine de outro afiliado (meli.la → /social/...): a página destaca o produto do link (título e foto no og:).
 * Acha o cartão com essa mesma foto e devolve a página do produto (sem afiliado de ninguém).
 */
export function showcaseProductUrl(html: string): string | null {
  const pic = html.match(/<meta property="og:image" content="[^"]*D_NQ_NP_(?:2X_)?(\d+-ML[A-Z]\d+)/)?.[1];
  if (!pic) return null;
  const cards = [...html.matchAll(/"metadata":\{"id":"(MLB\d+)"(?:,"product_id":"(MLB\d+)")?/g)];
  for (let i = 0; i < cards.length; i++) {
    const end = i + 1 < cards.length ? cards[i + 1].index! : cards[i].index! + 6000;
    const seg = html.slice(cards[i].index!, end);
    if (!seg.includes(pic)) continue;
    const url = seg.match(/"url":"((?:https?:)?(?:\\u002F\\u002F)?www\.mercadolivre\.com\.br[^"]+)"/)?.[1]?.replace(/\\u002F/g, "/");
    if (url) return (url.startsWith("http") ? url : `https://${url.replace(/^\/\//, "")}`).split("#")[0];
    return cards[i][2] ? `https://www.mercadolivre.com.br/p/${cards[i][2]}` : `https://produto.mercadolivre.com.br/${cards[i][1].replace("MLB", "MLB-")}`;
  }
  return null;
}

export async function resolveShowcase(url: string): Promise<string | null> {
  const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000),
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36", "accept-language": "pt-BR" } }).catch(() => null);
  if (!r?.ok) return null;
  return showcaseProductUrl(await r.text());
}
