import { describe, expect, it } from "vitest";
import { amazonAffiliateUrl, parseAsin, parseBRL, resolveAsin } from "../worker/collectors/amazon";
import { cleanMlUrl, isProductUrl, mlId, parseReais, parseSold } from "../worker/collectors/mercadolivre";
import { nicheFor, nicheText, parseNicheText } from "./settings";
import { domainOk } from "./trust";

describe("amazon", () => {
  it("extrai o ASIN dos formatos de link", () => {
    expect(parseAsin("https://www.amazon.com.br/Fone-JBL/dp/B0C1234567/ref=sr_1_1?keywords=x")).toBe("B0C1234567");
    expect(parseAsin("https://www.amazon.com.br/gp/product/b0c1234567?th=1")).toBe("B0C1234567");
    expect(parseAsin("https://www.amazon.com.br/gp/aw/d/B0C1234567/")).toBe("B0C1234567");
    expect(parseAsin("https://www.amazon.com.br/s?k=fone")).toBeUndefined();
  });
  it("recusa links de fora da Amazon Brasil", async () => {
    await expect(resolveAsin("https://www.amazon.com/dp/B0C1234567")).rejects.toThrow(/amazon\.com\.br/);
    await expect(resolveAsin("https://amazon.com.br.golpe.io/dp/B0C1234567")).rejects.toThrow();
    expect(await resolveAsin("https://www.amazon.com.br/x/dp/B0C1234567?tag=outro-20")).toBe("B0C1234567");
  });
  it("gera link com a sua tag e passa no filtro de domínio", () => {
    const u = amazonAffiliateUrl("B0C1234567", "rafa-20");
    expect(u).toBe("https://www.amazon.com.br/dp/B0C1234567?tag=rafa-20");
    expect(domainOk(u)).toBe(true);
  });
  it("lê preço em reais", () => {
    expect(parseBRL("R$ 1.234,56")).toBe(1234.56);
    expect(parseBRL("R$ 89,9")).toBe(89.9);
    expect(parseBRL("R$ 49")).toBe(49);
    expect(parseBRL(undefined)).toBeUndefined();
  });
});

describe("mercado livre", () => {
  it("lê preço do aria-label com centavos", () => {
    expect(parseReais("719 reais com 10 centavos")).toBe(719.1);
    expect(parseReais("Antes: 1.049 reais")).toBe(1049);
    expect(parseReais(null)).toBeUndefined();
  });
  it("lê quantidade vendida", () => {
    expect(parseSold("Mais de 100mil produtos vendidos.")).toBe(100000);
    expect(parseSold("| +500 vendidos")).toBe(500);
    expect(parseSold("Classificação 4.9 de 5 estrelas.")).toBeUndefined();
  });
  it("id e url limpa", () => {
    const href = "https://www.mercadolivre.com.br/celular-samsung-a07/p/MLB55034955?pdp_filters=deal%3AMLB1599405-1#polycard_client=offers&wid=MLB6646376566";
    expect(mlId(href)).toBe("MLB55034955");
    expect(cleanMlUrl(href)).toBe("https://www.mercadolivre.com.br/celular-samsung-a07/p/MLB55034955?pdp_filters=deal%3AMLB1599405-1");
    expect(mlId("https://produto.mercadolivre.com.br/MLB-123456-fone-_JM")).toBe("MLB123456");
    expect(isProductUrl(href)).toBe(true);
    expect(isProductUrl("https://produto.mercadolivre.com.br/MLB-123456-fone-_JM")).toBe(true);
    expect(isProductUrl("https://click1.mercadolivre.com.br/mclics/clicks/external/MLB/count?a=MLB123456")).toBe(false);
  });
});

describe("nichos", () => {
  const nk = parseNicheText("Casa: air fryer, panela\ntech: fone bluetooth, smartwatch\nlinha sem dois pontos");
  it("lê o texto do painel", () => {
    expect(nk).toEqual({ casa: ["air fryer", "panela"], tech: ["fone bluetooth", "smartwatch"] });
    expect(parseNicheText(nicheText(nk))).toEqual(nk);
  });
  it("escolhe o nicho pelo título", () => {
    expect(nicheFor("Fone de Ouvido Bluetooth JBL", nk)).toBe("tech");
    expect(nicheFor("Air Fryer Mondial 4L", nk)).toBe("casa");
    expect(nicheFor("Camiseta básica", nk)).toBeUndefined();
  });
});
