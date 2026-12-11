import { describe, expect, it } from "vitest";
import { guessTitle, parsePrices, shopeeIds, storeLinks, swapText } from "./radar";

const post = `🔥 *Air Fryer Mondial 4L Preta*

De R$ 399,90 por *R$ 249,90* 😱
🎟️ Use o cupom MONDIAL10
👉 https://s.shopee.com.br/AbC123.

📲 Entre no nosso grupo: https://chat.whatsapp.com/XYZ`;

describe("radar de concorrentes", () => {
  it("acha os links de loja (e ignora o convite do grupo)", () => {
    expect(storeLinks(post)).toEqual([{ store: "shopee", url: "https://s.shopee.com.br/AbC123" }]);
    expect(storeLinks("https://meli.la/1x https://amzn.to/2y https://site.com/a").map((l) => l.store)).toEqual(["mercadolivre", "amazon"]);
  });
  it("preço e preço cheio", () => {
    expect(parsePrices(post)).toEqual({ price: 249.9, listPrice: 399.9 });
    expect(parsePrices("R$ 1.299,00")).toEqual({ price: 1299, listPrice: undefined });
    expect(parsePrices("sem preço")).toEqual({});
  });
  it("nome do produto = 1ª linha boa", () => {
    expect(guessTitle(post)).toBe("Air Fryer Mondial 4L Preta");
    expect(guessTitle("🚨 OFERTA 🚨\nSmart TV 50 4K Samsung\nR$ 2.199")).toBe("Smart TV 50 4K Samsung");
  });
  it("troca o link pelo nosso e tira o convite do grupo deles", () => {
    const t = swapText(post, "https://nosso.com/r/air-ab");
    expect(t).toContain("👉 https://nosso.com/r/air-ab");
    expect(t).not.toContain("shopee.com.br");
    expect(t).not.toContain("chat.whatsapp.com");
    expect(t).not.toContain("Entre no nosso grupo");
    expect(swapText("Fone bom R$ 50", "https://n/r/x")).toBe("Fone bom R$ 50\n\n👉 https://n/r/x");
  });
  it("ids da Shopee nos dois formatos", () => {
    expect(shopeeIds("https://shopee.com.br/Air-Fryer-i.12345.67890123?x=1")).toEqual({ shopId: "12345", itemId: "67890123" });
    expect(shopeeIds("https://shopee.com.br/product/12345/67890123")).toEqual({ shopId: "12345", itemId: "67890123" });
  });
});
