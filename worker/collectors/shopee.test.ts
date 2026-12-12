import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { discountFraction, shopeeAuthHeader, shopeeSignature } from "./shopee";

describe("shopee", () => {
  it("assina SHA256(AppId + Timestamp + Payload + Secret) em hex minúsculo", () => {
    const payload = JSON.stringify({ query: "{ productOfferV2(keyword: \"fone\") { nodes { itemId } } }" });
    const expected = crypto.createHash("sha256").update("123456" + "1700000000" + payload + "segredo").digest("hex");
    expect(shopeeSignature("123456", 1700000000, payload, "segredo")).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    expect(shopeeAuthHeader("123456", 1700000000, payload, "segredo"))
      .toBe(`SHA256 Credential=123456, Timestamp=1700000000, Signature=${expected}`);
  });

  it("aceita desconto em percentual ou fração", () => {
    expect(discountFraction(50)).toBe(0.5);
    expect(discountFraction("0.3")).toBe(0.3);
    expect(discountFraction(0)).toBe(0);
    expect(discountFraction(null)).toBe(0);
  });
});

import { isRealCampaign } from "./shopee";
describe("campanhas da Shopee", () => {
  it("página de categoria não é campanha", () => {
    expect(isRealCampaign("- - Audio")).toBe(false);
    expect(isRealCampaign("12.12 Frete Grátis + Cupons")).toBe(true);
  });
});

import { cleanShopeeUrl } from "./shopee";
describe("link da Shopee de outro afiliado", () => {
  it("tira o código dele e deixa a página", () => {
    expect(cleanShopeeUrl("https://shopee.com.br/m/12-12?mmp_pid=an_18325530651&uls_trackid=57bqiqkl00hj&utm_campaign=-&utm_content=-&utm_medium=affiliates&utm_source=an_18325530651&utm_term=fzme8w79wp87"))
      .toBe("https://shopee.com.br/m/12-12");
    expect(cleanShopeeUrl("https://shopee.com.br/produto-i.123.456?sp_atk=x&xptdk=y")).toBe("https://shopee.com.br/produto-i.123.456");
  });
});
