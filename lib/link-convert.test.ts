import { describe, expect, it } from "vitest";
import { isMlShowcase, linksIn, storeOfLink } from "./link-convert";

describe("conversor de link", () => {
  it("reconhece a loja", () => {
    expect(storeOfLink("https://produto.mercadolivre.com.br/MLB-123-x")).toBe("mercadolivre");
    expect(storeOfLink("https://meli.la/2tbxQav")).toBe("mercadolivre");
    expect(storeOfLink("https://s.shopee.com.br/4qHw2YGfsg")).toBe("shopee");
    expect(storeOfLink("https://shopee.com.br/produto-i.1.2")).toBe("shopee");
    expect(storeOfLink("https://link.amazon/B01h73ANg")).toBe("amazon");
    expect(storeOfLink("https://www.amazon.com.br/dp/B0FPYV6K68")).toBe("amazon");
    expect(storeOfLink("https://ofertas.jocaindica.com/p/1")).toBeNull();
    expect(storeOfLink("https://shopee.com.br.golpe.com/x")).toBeNull();
    expect(storeOfLink("não é link")).toBeNull();
  });
  it("acha os links no texto colado", () => {
    expect(linksIn("olha https://meli.la/abc.\nhttps://amzn.to/x e https://meli.la/abc")).toEqual(["https://meli.la/abc", "https://amzn.to/x"]);
  });
  it("vitrine de outro afiliado no ML", () => {
    expect(isMlShowcase("https://www.mercadolivre.com.br/social/fulano?ref=x")).toBe(true);
    expect(isMlShowcase("https://www.mercadolivre.com.br/celular/p/MLB123")).toBe(false);
  });
});

import { showcaseProductUrl } from "./link-convert";
describe("vitrine de outro afiliado → produto", () => {
  it("acha o produto em destaque pela foto", () => {
    const html = `<meta property="og:image" content="https://http2.mlstatic.com/D_NQ_NP_946004-MLA117494209085_092026-P.webp"/>` +
      `"cards":[{"metadata":{"id":"MLB111","product_id":"MLB222"},"pictures":["999-MLA1"],"url":"www.mercadolivre.com.br\\u002Foutro\\u002Fp\\u002FMLB222"},` +
      `{"metadata":{"id":"MLB5674063453","product_id":"MLB77563450"},"pictures":["946004-MLA117494209085"],"url":"www.mercadolivre.com.br\\u002Fserum-facial\\u002Fp\\u002FMLB77563450"}]`;
    expect(showcaseProductUrl(html)).toBe("https://www.mercadolivre.com.br/serum-facial/p/MLB77563450");
  });
});
