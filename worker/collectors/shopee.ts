import crypto from "node:crypto";
import type { RawOffer } from "../../lib/db";

/**
 * Shopee Affiliate Open API (GraphQL).
 * Assinatura: SHA256(AppId + Timestamp + Payload + Secret), hex minúsculo; Timestamp em segundos.
 * Header:     Authorization: SHA256 Credential={AppId}, Timestamp={ts}, Signature={hash}
 * Payload = o body JSON exatamente como é enviado.
 */
export const SHOPEE_ENDPOINT = "https://open-api.affiliate.shopee.com.br/graphql";

export function shopeeSignature(appId: string, ts: number, payload: string, secret: string): string {
  return crypto.createHash("sha256").update(`${appId}${ts}${payload}${secret}`).digest("hex");
}

export function shopeeAuthHeader(appId: string, ts: number, payload: string, secret: string): string {
  return `SHA256 Credential=${appId}, Timestamp=${ts}, Signature=${shopeeSignature(appId, ts, payload, secret)}`;
}

export class ShopeeError extends Error {
  constructor(message: string, public code?: number) { super(message); }
}

const ERRORS: Record<number, string> = {
  10000: "erro interno da Shopee",
  10010: "erro de sintaxe na query",
  10020: "assinatura/credencial inválida (confira APP_ID, SECRET e o relógio do servidor)",
  10030: "limite de requisições atingido",
  10035: "sua conta ainda não tem acesso à Open API",
  11001: "parâmetro inválido",
};

async function gqlOnce<T>(query: string): Promise<T> {
  const appId = process.env.SHOPEE_APP_ID!;
  const secret = process.env.SHOPEE_SECRET!;
  const payload = JSON.stringify({ query });
  const ts = Math.floor(Date.now() / 1000);
  const res = await fetch(SHOPEE_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: shopeeAuthHeader(appId, ts, payload, secret) },
    body: payload,
  });
  const json = await res.json().catch(() => ({ errors: [{ message: `HTTP ${res.status}` }] }));
  if (json.errors?.length) {
    const e = json.errors[0];
    const code: number | undefined = e.extensions?.code;
    throw new ShopeeError(`Shopee ${code ?? ""} ${code && ERRORS[code] ? `${ERRORS[code]} (${e.message})` : e.message}`.trim(), code);
  }
  return json.data as T;
}

/** erro interno (10000) e limite (10030) costumam ser passageiros: tenta de novo com espera crescente */
async function gql<T>(query: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await gqlOnce<T>(query); }
    catch (e) {
      const code = (e as ShopeeError).code;
      if (attempt >= 3 || (code !== 10000 && code !== 10030)) throw e;
      await new Promise((r) => setTimeout(r, attempt * 5000 + Math.random() * 3000));
    }
  }
}

export const shopeeEnabled = () => !!(process.env.SHOPEE_APP_ID && process.env.SHOPEE_SECRET);

interface Node {
  itemId: number; productName: string; imageUrl: string; productLink: string; offerLink: string;
  priceMin: string; priceMax: string; priceDiscountRate: number | string; ratingStar: string; sales: number;
  shopId: number; shopName: string; shopType: number[] | null; commissionRate: string;
}

/** priceDiscountRate não é documentado: aceita 50 (percentual) ou 0.5 (fração) */
export function discountFraction(rate: number | string | null | undefined): number {
  const r = Number(rate) || 0;
  if (r <= 0) return 0;
  return r <= 1 ? r : r / 100;
}

/** sortType do productOfferV2: 1 relevância, 2 mais vendidos, 3 maior preço, 4 menor preço, 5 comissão */
export async function collectShopee(keyword: string, limit = 15, niche?: string, sortType = 2): Promise<RawOffer[]> {
  const data = await gql<{ productOfferV2: { nodes: Node[] } }>(
    `{ productOfferV2(keyword: ${JSON.stringify(keyword)}, sortType: ${sortType}, page: 1, limit: ${Math.min(50, Math.max(1, limit))}) {
      nodes { itemId productName imageUrl productLink offerLink priceMin priceMax priceDiscountRate
              ratingStar sales shopId shopName shopType commissionRate }
      pageInfo { page limit hasNextPage } } }`
  );
  return data.productOfferV2.nodes.map((n) => toRaw(n, niche));
}

/** Um produto pelo id (radar de concorrentes: o link deles vira o nosso) */
export async function shopeeItem(itemId: string, shopId?: string): Promise<RawOffer | null> {
  const data = await gql<{ productOfferV2: { nodes: Node[] } }>(
    `{ productOfferV2(itemId: ${Number(itemId)}${shopId ? `, shopId: ${Number(shopId)}` : ""}, page: 1, limit: 1) {
      nodes { itemId productName imageUrl productLink offerLink priceMin priceMax priceDiscountRate
              ratingStar sales shopId shopName shopType commissionRate } } }`
  );
  const n = data.productOfferV2.nodes[0];
  return n ? toRaw(n) : null;
}

function toRaw(n: Node, niche?: string): RawOffer {
  {
    const price = Number(n.priceMin);
    const off = discountFraction(n.priceDiscountRate);
    return {
      marketplace: "shopee",
      externalId: String(n.itemId),
      title: n.productName,
      imageUrl: n.imageUrl,
      url: n.productLink,
      affiliateUrl: n.offerLink, // já vem com seu ID de afiliado
      price,
      listPrice: off > 0 && off < 1 ? +(price / (1 - off)).toFixed(2) : undefined,
      category: niche,
      seller: {
        externalId: String(n.shopId),
        name: n.shopName,
        // shopType: 1 = Shopee Mall (oficial), 2 = Indicado (Star), 4 = Indicado+ (Star+)
        isOfficial: !!n.shopType?.includes(1),
        level: n.shopType?.includes(1) ? "mall" : n.shopType?.includes(4) ? "indicado_plus" : n.shopType?.includes(2) ? "indicado" : undefined,
        rating: n.shopType?.some((t) => t === 2 || t === 4) ? 4.8 : undefined,
      },
      productRating: Number(n.ratingStar) || undefined,
      productSales: n.sales,
      commissionRate: discountFraction(n.commissionRate) || undefined,
    } satisfies RawOffer;
  }
}

/** Campanhas oficiais da Shopee (cupons, frete grátis, datas) com link de afiliado — para o post de cupons */
export type ShopeeCampaign = { offerName: string; offerLink: string; originalLink: string; imageUrl: string; periodEndTime: number; commissionRate: string };
export async function shopeeCampaigns(limit = 20): Promise<ShopeeCampaign[]> {
  const data = await gql<{ shopeeOfferV2: { nodes: ShopeeCampaign[] } }>(
    `{ shopeeOfferV2(sortType: 2, page: 1, limit: ${limit}) { nodes { offerName offerLink originalLink imageUrl periodEndTime commissionRate } } }`,
  );
  const now = Date.now() / 1000;
  return (data.shopeeOfferV2?.nodes || []).filter((n) => n.offerLink && (!n.periodEndTime || n.periodEndTime > now) && isRealCampaign(n.offerName));
}

/** A API também devolve páginas de categoria ("- - Audio", "- - Beauty"): isso não é cupom nem campanha */
export function isRealCampaign(name: string): boolean {
  return !!name && !/^\s*-/.test(name) && /[a-zà-ú]{3}/i.test(name);
}

/** Tira de um link da Shopee o código de afiliado de outra pessoa (mmp_pid, utm_*, uls_trackid…) */
export function cleanShopeeUrl(url: string): string {
  const u = new URL(url);
  for (const k of [...u.searchParams.keys()]) if (/^(mmp_pid|uls_trackid|utm_|af_|smtt|sp_atk|xptdk|gads_|deep_and_deferred)/i.test(k)) u.searchParams.delete(k);
  u.hash = "";
  return u.toString().replace(/\?$/, "");
}

/** Link curto com o SEU código de afiliado para qualquer página da Shopee (produto, loja ou campanha como /m/12-12) */
export async function shopeeShortLink(originUrl: string, subIds: string[] = []): Promise<string> {
  const q = `mutation{generateShortLink(input:{originUrl:${JSON.stringify(cleanShopeeUrl(originUrl))},subIds:${JSON.stringify(subIds.slice(0, 5))}}){shortLink}}`;
  const d = await gql<{ generateShortLink: { shortLink: string } }>(q);
  if (!d.generateShortLink?.shortLink) throw new Error("Shopee não devolveu o link");
  return d.generateShortLink.shortLink;
}
