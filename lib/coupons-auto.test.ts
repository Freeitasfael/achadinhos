import { describe, expect, it } from "vitest";
import { couponValue, couponsPost, parseMlCoupon, parseVence } from "./coupons-auto";

const now = new Date("2026-12-11T15:00:00Z");
describe("cupons do Mercado Livre", () => {
  it("lê o cartão de cupom em R$", () => {
    const c = parseMlCoupon("R$80 OFF Multicategoria|Cupom|R$|80|OFF Multicategoria|Em produtos selecionados|Compra mínima|R$|2.000|Limite de|R$|80|Está esgotando!|Aplicar".split("|"), now)!;
    expect(c).toMatchObject({ discount: "R$ 80", scope: "Multicategoria", min_value: 2000, max_discount: 80, almost_gone: true, valid_until: null });
  });
  it("lê o cartão de cupom em % com validade", () => {
    const c = parseMlCoupon("10% OFF Maquininhas|Cupom 10% OFF Maquininhas|Em produtos selecionados|Compra mínima|R$|85|Limite de|R$|50|Vence 31 de dezembro|Aplicar".split("|"), now)!;
    expect(c).toMatchObject({ discount: "10%", min_value: 85, max_discount: 50, almost_gone: false });
    expect(c.valid_until).toBe("2027-01-01T02:59:00.000Z");
  });
  it("sem compra mínima e validade virando o ano", () => {
    const c = parseMlCoupon("30% OFF em LIQUIDA|Cupom 30% OFF em LIQUIDA|Sem compra mínima.|Limite de|R$|10.000|Aplicar".split("|"), now)!;
    expect(c).toMatchObject({ scope: "LIQUIDA", min_value: null, max_discount: 10000 });
    expect(parseVence("Vence 2 de janeiro", now)?.slice(0, 4)).toBe("2027");
    expect(parseVence("Vence hoje", now)).toBe("2026-12-12T02:59:00.000Z");
  });
  it("cupom que não é cupom fica de fora", () => {
    expect(parseMlCoupon(["Ver mais 579 cupons"], now)).toBeNull();
  });
  it("valor: R$ 15 acima de R$ 100 vale mais que R$ 80 acima de R$ 2.000; R$ 5 não posta", () => {
    const a = couponValue({ discount: "R$ 15", min_value: 100, max_discount: 15, title: "R$15 OFF Multicategoria" });
    const b = couponValue({ discount: "R$ 80", min_value: 2000, max_discount: 80, title: "R$80 OFF Multicategoria" });
    expect(a).toBeGreaterThan(b);
    expect(couponValue({ discount: "R$ 5", min_value: 50, max_discount: 5 })).toBe(0);
    expect(couponValue({ discount: "50%", min_value: 5, max_discount: 5000, title: "50% OFF" })).toBe(0);
    expect(couponValue({ discount: "R$ 50", min_value: 1000, max_discount: 50, title: "R$50 OFF PRIMEIRA COMPRA" })).toBe(0);
  });
  it("monta o post do ML com o link da página", () => {
    const t = couponsPost("mercadolivre", [
      { store: "mercadolivre", code: null, title: "R$15 OFF Multicategoria", discount: "R$ 15", description: null, min_value: 100, max_discount: 15, valid_until: null, almost_gone: true, link: null, status: "valid" },
    ], "https://meli.la/abc")!;
    expect(t).toContain("*R$ 15 OFF* em Multicategoria — acima de R$");
    expect(t).toContain("⚠️ esgotando");
    expect(t).toContain("https://meli.la/abc");
    expect(couponsPost("amazon", [], null)).toBeNull();
  });
});

import { couponsPost as cp2, postLink } from "./coupons-auto";
describe("produtos com cupom no post do ML", () => {
  const prod = { title: "Cafeteira Nespresso Essenza Mini", price: 529.9, coupon_price: 489, coupon_text: "🎟️ Com cupom na página: *R$ 489,00*", link: "https://x.onrender.com/r/cafeteira-ab" };
  it("entra com link de afiliado, mesmo sem cupom geral", () => {
    const t = cp2("mercadolivre", [], null, [prod])!;
    expect(t).toContain("Produtos com cupom aplicável");
    expect(t).toContain("https://x.onrender.com/r/cafeteira-ab");
    expect(cp2("mercadolivre", [], null, [])).toBeNull();
  });
  it("acha o link curto no texto do post", () => {
    expect(postLink("🔥 x\n\n👉 https://a.onrender.com/r/fone-1a")).toBe("https://a.onrender.com/r/fone-1a");
  });
});
