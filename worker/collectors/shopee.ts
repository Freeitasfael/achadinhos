import crypto from "node:crypto";
import type { RawOffer } from "../../lib/db";

const ENDPOINT = "https://open-api.affiliate.shopee.com.br/graphql";

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const appId = process.env.SHOPEE_APP_ID!;
  const secret = process.env.SHOPEE_SECRET!;
  const payload = JSON.stringify({ query, variables });
  const ts = Math.floor(Date.now() / 1000);
  const signature = crypto.createHash("sha256").update(`${appId}${ts}${payload}${secret}`).digest("hex");
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `SHA256 Credential=${appId}, Timestamp=${ts}, Signature=${signature}`,
    },
    body: payload,
  });
  const json = await res.json();
  if (json.errors) throw new Error("Shopee: " + JSON.stringify(json.errors));
  return json.data as T;
}

export const shopeeEnabled = () => !!(process.env.SHOPEE_APP_ID && process.env.SHOPEE_SECRET);

interface Node {
  itemId: number; productName: string; imageUrl: string; productLink: string; offerLink: string;
  priceMin: string; priceMax: string; priceDiscountRate: number; ratingStar: string; sales: number;
  shopId: number; shopName: string; shopType: number[];
}

export async function collectShopee(keyword: string, limit = 20): Promise<RawOffer[]> {
  const data = await gql<{ productOfferV2: { nodes: Node[] } }>(
    `query($kw:String,$limit:Int){ productOfferV2(keyword:$kw, sortType:2, page:1, limit:$limit){
      nodes{ itemId productName imageUrl productLink offerLink priceMin priceMax priceDiscountRate
             ratingStar sales shopId shopName shopType } } }`,
    { kw: keyword, limit }
  );
  return data.productOfferV2.nodes.map((n) => {
    const price = Number(n.priceMin);
    const rate = n.priceDiscountRate || 0;
    return {
      marketplace: "shopee",
      externalId: String(n.itemId),
      title: n.productName,
      imageUrl: n.imageUrl,
      url: n.productLink,
      affiliateUrl: n.offerLink, // já vem com seu ID de afiliado
      price,
      listPrice: rate > 0 ? +(price / (1 - rate / 100)).toFixed(2) : undefined,
      category: keyword,
      seller: {
        externalId: String(n.shopId),
        name: n.shopName,
        // shopType: 1 = Shopee Mall (oficial), 2 = Preferred, 4 = Preferred+
        isOfficial: n.shopType?.includes(1),
        rating: n.shopType?.some((t) => t === 2 || t === 4) ? 4.8 : undefined,
      },
      productRating: Number(n.ratingStar) || undefined,
      productSales: n.sales,
    } satisfies RawOffer;
  });
}
