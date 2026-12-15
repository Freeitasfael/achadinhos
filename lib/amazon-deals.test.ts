import { describe, expect, it } from "vitest";
import { dealsFromCards, dealsWindow, isAlcohol, parseDealCard, pickDeals } from "./amazon-deals";

describe("parseDealCard", () => {
  it("lê % off, preço e preço cheio", () => {
    const d = parseDealCard("B0ABCDEF12", "Fone Bluetooth X", "35% off Ofertas 12.12 R$ 129,90 De: R$ 199,90 Fone Bluetooth X");
    expect(d).toMatchObject({ pctOff: 35, price: 129.9, listPrice: 199.9, prime: false });
  });
  it("marca Oferta Exclusiva Prime e preço com milhar", () => {
    const d = parseDealCard("B0ABCDEF13", "TV 50", "20% off Oferta Exclusiva Prime R$ 1.999,00 De: R$ 2.499,00");
    expect(d).toMatchObject({ pctOff: 20, price: 1999, listPrice: 2499, prime: true });
  });
  it("calcula o % quando o card não traz", () => {
    expect(parseDealCard("B0ABCDEF14", "Panela", "R$ 50,00 De: R$ 100,00").pctOff).toBe(50);
  });
});

describe("pickDeals", () => {
  const d = (asin: string, pctOff: number, price: number, title = "Produto", prime = false) => ({ asin, title, price, pctOff, prime });
  it("filtra e ordena por % off, no máximo 8", () => {
    const list = [
      d("A000000001", 40, 100),
      d("A000000002", 29, 100), // pouco desconto
      d("A000000003", 50, 20), // barato demais
      d("A000000004", 60, 100, "Produto", true), // Prime exclusivo
      d("A000000005", 70, 100, "Whisky Johnnie Walker 1L"), // bebida
      d("A000000006", 45, 100), // repetido recente
      d("A000000007", 55, 30),
      d("A000000001", 40, 100), // duplicado na página
    ];
    expect(pickDeals(list, new Set(["A000000006"])).map((x) => x.asin)).toEqual(["A000000007", "A000000001"]);
    const many = Array.from({ length: 12 }, (_, i) => d(`B00000000${i % 10}`.slice(0, 9) + String.fromCharCode(65 + i), 30 + i, 50));
    expect(pickDeals(many, new Set())).toHaveLength(8);
  });
  it("reconhece bebida alcoólica sem pegar palavras parecidas", () => {
    expect(isAlcohol("Vinho Tinto Casillero")).toBe(true);
    expect(isAlcohol("Cachaça 51")).toBe(true);
    expect(isAlcohol("Saquê Seco 750ml")).toBe(true);
    expect(isAlcohol("Kit Taças para Gin")).toBe(true);
    expect(isAlcohol("Vinheta de presente")).toBe(false);
    expect(isAlcohol("Aspirador Rumo X")).toBe(false);
  });
});

describe("dealsWindow", () => {
  it("só nas horas 9, 14 e 19 de São Paulo", () => {
    expect(dealsWindow(new Date("2026-12-15T12:30:00Z"))).toBe("2026-12-15@9"); // 9h30 em SP
    expect(dealsWindow(new Date("2026-12-15T17:05:00Z"))).toBe("2026-12-15@14");
    expect(dealsWindow(new Date("2026-12-15T22:59:00Z"))).toBe("2026-12-15@19");
    expect(dealsWindow(new Date("2026-12-15T13:00:00Z"))).toBeNull(); // 10h
  });
});

describe("dealsFromCards", () => {
  it("junta os links do mesmo produto (como na página /deals de 15/12)", () => {
    const u = (s: string) => `https://www.amazon.com.br/Whisky-Glenlivet/dp/B07FPZQZK4?ref=dlx_deals${s}`;
    const deals = dealsFromCards([
      { href: u(""), title: "Whisky The Glenlivet Founder's Reserve - 750 ml", text: "" },
      { href: u("_c2"), title: "", text: "34% off\nOferta\nPreço da Oferta: R$ 242,99\nR$242\n,\n99\nDe: \nDe: R$ 368,90\nR$368,90\n\nWhisky The Glenlivet Founder's Reserve - 750 ml" },
      { href: u("_rv#customerReviews"), title: "Ver avaliações de clientes", text: "4,8 de 51.601 avaliações globais5 estrelas 89%" },
      { href: "https://www.amazon.com.br/x/dp/B0FSCPXMT7?ref=a", title: "", text: "" }, // card sem preço: ignorado
      { href: "https://www.amazon.com.br/x/dp/B0FLZPJYYR?ref=a", title: "", text: "55% off\nOferta\nPreço da Oferta: R$ 116,89\nDe: R$ 259,90\n\nOster Moedor de Café Elétrico Inox" },
    ]);
    expect(deals).toEqual([
      { asin: "B07FPZQZK4", title: "Whisky The Glenlivet Founder's Reserve - 750 ml", price: 242.99, listPrice: 368.9, pctOff: 34, prime: false },
      { asin: "B0FLZPJYYR", title: "Oster Moedor de Café Elétrico Inox", price: 116.89, listPrice: 259.9, pctOff: 55, prime: false },
    ]);
    expect(pickDeals(deals, new Set()).map((d) => d.asin)).toEqual(["B0FLZPJYYR"]); // whisky fica de fora
  });
});
