import { describe, expect, it } from "vitest";
import { domainOk, FAKE_DISCOUNT_CAP, scoreOffer, type TrustInput } from "./trust";
import type { RawOffer } from "./db";

const MIN_SCORE = 70;
const TERMS = ["réplica", "replica", "1ª linha", "primeira linha", "similar ao original", "aaa"];

const offer = (o: Partial<RawOffer> = {}): RawOffer => ({
  marketplace: "mercadolivre",
  externalId: "MLB123",
  title: "Fone Bluetooth JBL Tune 520BT",
  url: "https://produto.mercadolivre.com.br/MLB-123-fone",
  affiliateUrl: "https://meli.la/1abcXyz",
  price: 199.9,
  listPrice: 299.9,
  seller: { externalId: "jbl", name: "JBL", isOfficial: true, rating: 4.9, sales: 50000 },
  productRating: 4.8,
  productSales: 5000,
  ...o,
});

const run = (o: RawOffer, extra: Partial<TrustInput> = {}) =>
  scoreOffer({ offer: o, blockedTerms: TERMS, sellerBlacklisted: false, priceHistory: [], ...extra });

const passes = (r: ReturnType<typeof scoreOffer>) => !r.blocked && r.score >= MIN_SCORE;

describe("antigolpe", () => {
  it("oferta boa passa", () => {
    const r = run(offer(), { priceHistory: [289.9, 299.9, 279.9, 299.9] });
    expect(r.blocked).toBe(false);
    expect(r.score).toBeGreaterThanOrEqual(MIN_SCORE);
    expect(passes(r)).toBe(true);
  });

  it("réplica é bloqueada (com ou sem acento, maiúscula)", () => {
    for (const title of ["Tênis Nike Air Réplica Premium", "TENIS NIKE REPLICA", "Relógio 1ª linha"]) {
      const r = run(offer({ title }));
      expect(r.blocked, title).toBe(true);
      expect(r.reasons.join()).toMatch(/termo proibido/);
    }
  });

  it("link fora do domínio oficial é bloqueado", () => {
    for (const affiliateUrl of [
      "https://mercadolivre.com.br.promo-hoje.ru/MLB-123",
      "https://bit.ly/3xYz",
      "https://mercadoIivre.com.br/MLB-123", // I maiúsculo no lugar do l
      "http://produto.mercadolivre.com.br/MLB-123", // sem https
    ]) {
      const r = run(offer({ affiliateUrl }));
      expect(r.blocked, affiliateUrl).toBe(true);
      expect(r.reasons.join()).toMatch(/fora de domínio oficial/);
    }
    expect(domainOk("https://meli.la/2sCSJgd")).toBe(true);
    expect(domainOk("https://meli.la.golpe.com/2sCSJgd")).toBe(false);
    expect(domainOk("https://www.amazon.com.br/dp/B0ABC?tag=x-20")).toBe(true);
  });

  it("desconto acima de 80% com loja nova é bloqueado", () => {
    const r = run(offer({
      title: "iPhone 15 Pro Max 256GB",
      price: 899, listPrice: 8999,
      seller: { externalId: "loja-nova", name: "Ofertas Top", isOfficial: false, sales: 12 },
      productSales: 3, productRating: undefined,
    }));
    expect(r.blocked).toBe(true);
    expect(r.reasons.join()).toMatch(/loja nova/);
  });

  it("desconto acima de 80% com reputação desconhecida também é bloqueado", () => {
    const r = run(offer({
      price: 50, listPrice: 400,
      seller: { externalId: "x", isOfficial: false },
    }));
    expect(r.blocked).toBe(true);
  });

  it("falso desconto não passa mesmo sendo loja oficial com nota máxima", () => {
    // "De R$ 299,90 por R$ 199,90", mas 199,90 é o preço de sempre
    const r = run(offer(), { priceHistory: [199.9, 199.9, 205, 199.9, 194.9] });
    expect(r.blocked).toBe(false);
    expect(r.score).toBeLessThanOrEqual(FAKE_DISCOUNT_CAP);
    expect(r.score).toBeLessThan(MIN_SCORE);
    expect(r.reasons.join()).toMatch(/falso desconto/);
    expect(passes(r)).toBe(false);
  });

  it("loja na blacklist é bloqueada mesmo com score alto", () => {
    const r = run(offer(), { sellerBlacklisted: true });
    expect(r.blocked).toBe(true);
  });
});

describe("marca premium", () => {
  const base = (title: string, seller: Partial<RawOffer["seller"]>): RawOffer => ({
    marketplace: "shopee", externalId: "1", title, price: 4999, url: "https://shopee.com.br/x",
    affiliateUrl: "https://s.shopee.com.br/x", seller: { id: "s", name: "loja", isOfficial: false, ...seller },
  } as RawOffer);
  const run = (o: RawOffer) => scoreOffer({ offer: o, blockedTerms: [], sellerBlacklisted: false, priceHistory: [] });
  it("iPhone de loja comum não passa", () => {
    expect(passes(run(base("Apple iPhone 15 128GB", { rating: 4.6, sales: 800 })))).toBe(false);
  });
  it("iPhone de loja oficial passa", () => {
    expect(passes(run(base("Apple iPhone 15 128GB", { isOfficial: true, rating: 4.9, sales: 20000 })))).toBe(true);
  });
  it("capinha para iPhone não é tratada como premium", () => {
    expect(run(base("Capinha Para iPhone 15 Silicone", { rating: 4.6, sales: 800 })).reasons.join()).not.toContain("premium");
  });
});
