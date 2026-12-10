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

export type Marketplace = "shopee" | "amazon" | "mercadolivre";

/** Oferta normalizada, independente do marketplace */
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
  };
  productRating?: number;   // 0..5
  productSales?: number;
  freeShipping?: boolean;   // frete grátis (ML: card; Shopee: não informado pela API)
  full?: boolean;           // ML Full (entrega rápida pelo ML)
  commissionRate?: number;  // fração (0.07 = 7%); Shopee informa na API, ML/Amazon não
}
