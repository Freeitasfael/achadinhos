import { describe, expect, it } from "vitest";
import { applyFilters, filtersFromForm, sellerMatches, valueScore } from "./value";
import { mlPriceRange, parseRating } from "../worker/collectors/mercadolivre";

describe("busca: filtros e custo-benefício", () => {
  it("nível do vendedor", () => {
    expect(sellerMatches("mall", "oficial")).toBe(true);
    expect(sellerMatches("platinum", "oficial")).toBe(false);
    expect(sellerMatches("gold", "top")).toBe(true);
    expect(sellerMatches("lider", "top")).toBe(false);
    expect(sellerMatches("indicado", "bom")).toBe(true);
    expect(sellerMatches(undefined, "bom")).toBe(false);
    expect(sellerMatches(undefined, "todos")).toBe(true);
  });
  it("custo-benefício: nem o mais barato nem o mais caro", () => {
    const mid = 200;
    const barato = valueScore({ price: 90, score: 60 }, mid).value;                        // barato, vendedor fraco
    const bom = valueScore({ price: 190, score: 90, rating: 4.8, sold: 5000, level: "oficial" }, mid).value;
    const caro = valueScore({ price: 420, score: 90, rating: 4.8, sold: 5000, level: "oficial" }, mid).value;
    expect(bom).toBeGreaterThan(barato);
    expect(bom).toBeGreaterThan(caro);
  });
  it("aplica preço, avaliação e ordem; aprovados primeiro", () => {
    const items = [
      { price: 50, rating: 4.9, approved: true, value: 70, sold: 10 },
      { price: 150, rating: 4.2, approved: true, value: 90, sold: 900 },
      { price: 300, rating: 4.7, approved: true, value: 80, sold: 50 },
      { price: 120, rating: 5, approved: false, value: 99 },
    ];
    expect(applyFilters(items).map((i) => i.price)).toEqual([150, 300, 50, 120]);
    expect(applyFilters(items, { max: 200, sort: "barato" }).map((i) => i.price)).toEqual([50, 150, 120]);
    expect(applyFilters(items, { rating: 4.5 }).map((i) => i.price)).toEqual([300, 50, 120]);
    expect(applyFilters(items, { sort: "vendidos" })[0].price).toBe(150);
  });
  it("formulário vazio = todos e custo-benefício", () => {
    expect(filtersFromForm(() => null)).toEqual({ seller: "todos", sort: "custo", rating: undefined, min: undefined, max: undefined });
    expect(filtersFromForm((k) => ({ max: "400", seller: "top" } as Record<string, string>)[k] ?? null).max).toBe(400);
  });
  it("ML: faixa de preço na busca e avaliação do card", () => {
    expect(mlPriceRange(100, 500)).toBe("_PriceRange_100-500");
    expect(mlPriceRange(undefined, 400)).toBe("_PriceRange_0-400");
    expect(mlPriceRange()).toBe("");
    expect(parseRating("Classificação 4,8 de 5 estrelas. 1234 avaliações")).toBe(4.8);
    expect(parseRating("4.7 | +10mil vendidos")).toBe(4.7);
    expect(parseRating("Frete grátis")).toBeUndefined();
  });
});

import { filtersText } from "./value";
describe("busca com o filtro das Avaliadas", () => {
  it("lê nota, desconto e frete do formulário", () => {
    const m: Record<string, string> = { ms: "60", md: "30", fs: "on", seller: "todos", sort: "custo" };
    const f = filtersFromForm((k) => m[k] ?? null);
    expect(f).toMatchObject({ minScore: 60, minDiscount: 30, freeShipping: true });
    expect(filtersText(f, (n) => `R$ ${n}`)).toContain("nota 60+ · 30%+ de desconto · frete grátis");
  });
  it("nota 0 = passa tudo (menos golpe); nota 70 não aparece (é o padrão)", () => {
    expect(filtersFromForm((k) => (k === "ms" ? "0" : null)).minScore).toBe(0);
    expect(filtersText({ minScore: 70 }, String)).not.toContain("nota");
  });
});
