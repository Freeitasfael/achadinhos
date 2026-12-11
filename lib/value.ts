/**
 * Filtros e "custo-benefício" da tela Buscar produto (pedido em 11/12/2026).
 * Custo-benefício (0 a 100) = vendedor confiável + produto bem avaliado + muito vendido + preço bom perto dos outros.
 * Nem o mais barato nem o mais caro: o que tem a melhor combinação.
 */
import type { SellerLevel } from "./db";

export type SellerFilter = "todos" | "oficial" | "top" | "bom";
export type SortBy = "custo" | "barato" | "vendidos" | "avaliados";
export interface SearchFilters {
  seller?: SellerFilter; rating?: number; min?: number; max?: number; sort?: SortBy;
  /** mesmo filtro da tela Avaliadas: nota antigolpe mínima, desconto mínimo (%) e só frete grátis */
  minScore?: number; minDiscount?: number; freeShipping?: boolean;
}

export const SELLER_FILTERS: Record<SellerFilter, string> = {
  todos: "Todos os vendedores",
  oficial: "Só loja oficial / Shopee Mall",
  top: "Top: + MercadoLíder Platinum/Gold e Shopee Indicado+",
  bom: "Bons: + qualquer MercadoLíder e Shopee Indicado",
};
export const SORTS: Record<SortBy, string> = {
  custo: "Melhor custo-benefício (recomendado)",
  barato: "Menor preço",
  vendidos: "Mais vendidos",
  avaliados: "Mais bem avaliados",
};
export const LEVEL_LABEL: Record<SellerLevel, string> = {
  oficial: "Loja oficial", platinum: "MercadoLíder Platinum", gold: "MercadoLíder Gold", lider: "MercadoLíder",
  mall: "Shopee Mall", indicado_plus: "Shopee Indicado+", indicado: "Shopee Indicado",
};
const LEVEL_POINTS: Record<SellerLevel, number> = { oficial: 1, mall: 1, platinum: 0.95, indicado_plus: 0.85, gold: 0.85, lider: 0.7, indicado: 0.7 };

export function sellerMatches(level: SellerLevel | undefined, f: SellerFilter = "todos"): boolean {
  if (f === "todos") return true;
  if (!level) return false;
  if (f === "oficial") return level === "oficial" || level === "mall";
  if (f === "top") return ["oficial", "mall", "platinum", "gold", "indicado_plus"].includes(level);
  return true; // "bom": qualquer nível
}

export interface ValueInput { price: number; score: number; rating?: number; sold?: number; level?: SellerLevel }

/** Nota de custo-benefício e o porquê (para mostrar ao usuário) */
export function valueScore(it: ValueInput, medianPrice: number): { value: number; why: string[] } {
  const why: string[] = [];
  const trust = Math.max(0, Math.min(1, it.score / 100));
  const rating = it.rating ? Math.max(0, Math.min(1, (it.rating - 3.5) / 1.5)) : 0.4;
  const sold = Math.min(1, Math.log10((it.sold ?? 0) + 1) / 4); // 10 mil vendidos = nota cheia
  const level = it.level ? LEVEL_POINTS[it.level] : 0.3;
  const rel = medianPrice > 0 ? it.price / medianPrice : 1;
  const price = Math.max(0, Math.min(1, 1 - (rel - 0.6) / 0.8)); // 60% da mediana = nota cheia; 140% = zero
  if (it.level) why.push(LEVEL_LABEL[it.level]);
  if (it.rating && it.rating >= 4.5) why.push(`⭐ ${String(it.rating).replace(".", ",")}`);
  if ((it.sold ?? 0) >= 100) why.push(`${soldText(it.sold!)} vendidos`);
  if (rel <= 0.85) why.push("preço abaixo dos outros");
  const value = Math.round(100 * (0.3 * trust + 0.2 * rating + 0.2 * sold + 0.15 * level + 0.15 * price));
  return { value, why };
}

export const soldText = (n: number) => (n >= 1000 ? `${String(Math.round(n / 100) / 10).replace(".", ",")} mil` : String(n));

export function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  if (!s.length) return 0;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

type Filterable = { price: number; rating?: number; level?: SellerLevel; sold?: number; value?: number; approved: boolean };

/** Aplica os filtros e a ordem escolhida (aprovados primeiro) */
export function applyFilters<T extends Filterable>(items: T[], f: SearchFilters = {}): T[] {
  const ok = items.filter((r) =>
    (!f.min || r.price >= f.min) && (!f.max || r.price <= f.max) &&
    (!f.rating || (r.rating ?? 0) >= f.rating) && sellerMatches(r.level, f.seller));
  const by: Record<SortBy, (a: T, b: T) => number> = {
    custo: (a, b) => (b.value ?? 0) - (a.value ?? 0) || a.price - b.price,
    barato: (a, b) => a.price - b.price,
    vendidos: (a, b) => (b.sold ?? 0) - (a.sold ?? 0),
    avaliados: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.sold ?? 0) - (a.sold ?? 0),
  };
  return ok.sort((a, b) => Number(b.approved) - Number(a.approved) || by[f.sort ?? "custo"](a, b));
}

/** Lê os filtros do formulário (o que vier vazio fica "todos") */
export function filtersFromForm(get: (k: string) => string | null): SearchFilters {
  const num = (k: string) => { const n = Number(String(get(k) ?? "").replace(",", ".")); return n > 0 ? n : undefined; };
  const seller = (get("seller") ?? "todos") as SellerFilter;
  const sort = (get("sort") ?? "custo") as SortBy;
  return {
    seller: seller in SELLER_FILTERS ? seller : "todos", sort: sort in SORTS ? sort : "custo",
    rating: num("rating"), min: num("min"), max: num("max"),
    minScore: get("ms") == null || get("ms") === "" ? undefined : Math.max(0, Math.min(100, Math.round(Number(get("ms")) || 0))),
    minDiscount: num("md"), freeShipping: get("fs") === "on" || undefined,
  };
}

/** Resumo legível dos filtros ("Loja oficial · até R$ 500 · ⭐ 4,5+") */
export function filtersText(f: SearchFilters | null | undefined, brl: (n: number) => string): string {
  if (!f) return SORTS.custo;
  const parts: string[] = [];
  const short: Record<SellerFilter, string> = { todos: "", oficial: "Só loja oficial", top: "Vendedores top", bom: "Bons vendedores" };
  if (f.seller && f.seller !== "todos") parts.push(short[f.seller]);
  if (f.min && f.max) parts.push(`${brl(f.min)} a ${brl(f.max)}`);
  else if (f.min) parts.push(`a partir de ${brl(f.min)}`);
  else if (f.max) parts.push(`até ${brl(f.max)}`);
  if (f.rating) parts.push(`⭐ ${String(f.rating).replace(".", ",")}+`);
  if (f.minScore != null && f.minScore !== 70) parts.push(f.minScore ? `nota ${f.minScore}+` : "passa tudo (menos golpe)");
  if (f.minDiscount) parts.push(`${f.minDiscount}%+ de desconto`);
  if (f.freeShipping) parts.push("frete grátis");
  parts.push(SORTS[f.sort ?? "custo"].replace(" (recomendado)", ""));
  return parts.join(" · ");
}
