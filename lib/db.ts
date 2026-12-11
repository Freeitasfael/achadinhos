import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;
/** Cliente criado só na primeira chamada (permite build sem .env) */
export const db = new Proxy({} as SupabaseClient, {
  get(_, prop) {
    client ??= createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false },
    });
    return Reflect.get(client, prop);
  },
});

/** Lê todas as linhas de uma consulta, de 1000 em 1000 (o Supabase devolve no máximo 1000 por vez) */
export async function fetchAll<T>(q: () => { range: (a: number, b: number) => PromiseLike<{ data: any; error: any }> }): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await q().range(i, i + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

export type Marketplace = "shopee" | "amazon" | "mercadolivre";

/** Oferta normalizada, independente do marketplace */
/** Nível do vendedor: ML (oficial, MercadoLíder Platinum/Gold/Líder) e Shopee (Mall, Indicado+, Indicado) */
export type SellerLevel = "oficial" | "platinum" | "gold" | "lider" | "mall" | "indicado_plus" | "indicado";

export interface RawOffer {
  marketplace: Marketplace;
  externalId: string;
  title: string;
  imageUrl?: string;
  url: string;              // link original do produto
  affiliateUrl?: string;    // pode ser gerado depois
  price: number;
  listPrice?: number;
  category?: string;
  seller: {
    externalId: string;
    name?: string;
    rating?: number;        // 0..5
    sales?: number;
    isOfficial?: boolean;
    /** nível do vendedor na loja (filtro da busca) */
    level?: SellerLevel;
  };
  productRating?: number;   // 0..5
  productSales?: number;
  freeShipping?: boolean;   // frete grátis (ML: card; Shopee: não informado pela API)
  full?: boolean;           // ML Full (entrega rápida pelo ML)
  /** cupom aplicável na página do produto (linha pronta do post) e preço final com ele */
  coupon?: string; couponPrice?: number;
  commissionRate?: number;  // fração (0.07 = 7%); Shopee informa na API, ML/Amazon não
}
