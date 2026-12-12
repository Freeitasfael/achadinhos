import { describe, expect, it } from "vitest";
import { parseRadarCoupon, radarCouponLines } from "./radar-coupons";

const ml = "🛍️Sérum Facial de Cobre GHK-Cu 3%\n\nde R$ 69,90\n💸por *R$ 38,21* 🚨🚨\nCupom: *LEVEAGORA35*\n_Aplique o cupom no carrinho ou área de pagamento_\n🏬 Mercado Livre\n\n👉Link produto: https://ofertas.jocaindica.com/p/11453?src=grupo";
const shp = "🛍️Chinelo Nuvem Infantil\n\n💸*R$ 19,99 c/ cupom* 🚨🚨\nCupom: *ATIVE O CUPOM 20% OFF*\n🏬 Shopee\n\n👉Link produto: https://ofertas.jocaindica.com/p/11456?src=grupo\n\nResgate o cupom aqui: https://s.shopee.com.br/1LVZWH2XcX";
const anuncio = "🛍️Kit 4 Cuecas Boxer Lupo\n⭐ 4.9\n\nde R$ 299,99\n💸por *R$ 85,69 c/ cupom* 🚨🚨\nCupom:*R$ 4,51 OFF*\n_Aplique o cupom no anúncio do produto_\n\n👉Link produto: https://ofertas.jocaindica.com/p/11448?src=grupo";

describe("cupons nos posts dos concorrentes", () => {
  it("código do ML", () => {
    expect(parseRadarCoupon(ml)).toMatchObject({ kind: "codigo", code: "LEVEAGORA35" });
  });
  it("cupom de resgate da Shopee (ATIVE O CUPOM não é código)", () => {
    expect(parseRadarCoupon(shp)).toMatchObject({ kind: "ativar", discount: "20% OFF", voucherUrl: "https://s.shopee.com.br/1LVZWH2XcX", priceWithCoupon: 19.99 });
  });
  it("cupom no anúncio", () => {
    expect(parseRadarCoupon(anuncio)).toMatchObject({ kind: "anuncio", discount: "R$ 4,51 OFF", priceWithCoupon: 85.69 });
  });
  it("post sem cupom", () => {
    expect(parseRadarCoupon("🔥 Air fryer por R$ 299\nhttps://meli.la/abc")).toBeNull();
    expect(parseRadarCoupon("SAIU CUPOM SHOPEE!\n\nResgate aqui: https://s.shopee.com.br/3g5xImPeKG")).toMatchObject({ kind: "ativar" });
  });
  it("linhas no nosso post: link de resgate é SEMPRE o nosso", () => {
    const c = parseRadarCoupon(shp)!;
    const l = radarCouponLines(c, 24.99, "https://s.shopee.com.br/NOSSO");
    expect(l.join("\n")).toContain("https://s.shopee.com.br/NOSSO");
    expect(l.join("\n")).not.toContain("1LVZWH2XcX");
    expect(radarCouponLines(c, 24.99, null)).toEqual([]);
    expect(radarCouponLines(parseRadarCoupon(ml)!, 38.21)[0]).toBe("🎟️ Cupom: *LEVEAGORA35*");
  });
});

import { swapText } from "./radar";
import { couponsPost } from "./coupons-auto";
describe("nenhum link de concorrente no nosso post", () => {
  const shp = "🛍️Chinelo Nuvem Infantil\n\n💸*R$ 19,99 c/ cupom*\nCupom: *ATIVE O CUPOM 20% OFF*\n🏬 Shopee\n\n👉Link produto: https://ofertas.jocaindica.com/p/11456?src=grupo\n\nResgate o cupom aqui: https://s.shopee.com.br/1LVZWH2XcX\nVem pro grupo: https://chat.whatsapp.com/ABC";
  it("site deles vira o nosso link; resgate vira o nosso", () => {
    const out = swapText(shp, "https://nosso.onrender.com/r/chinelo-1", { theirs: "https://s.shopee.com.br/1LVZWH2XcX", ours: "https://s.shopee.com.br/NOSSO" });
    expect(out).toContain("👉Link produto: https://nosso.onrender.com/r/chinelo-1");
    expect(out).toContain("Resgate o cupom aqui: https://s.shopee.com.br/NOSSO");
    expect(out).not.toMatch(/jocaindica|1LVZWH2XcX|chat\.whatsapp/);
  });
  it("sem o nosso link de resgate, a linha do resgate sai inteira", () => {
    const out = swapText(shp, "https://nosso.onrender.com/r/chinelo-1");
    expect(out).not.toMatch(/Resgate o cupom aqui|1LVZWH2XcX|jocaindica/);
  });
  it("códigos vistos 2+ vezes entram no post de cupons do ML", () => {
    const base = { store: "mercadolivre", title: null, description: null, min_value: null, max_discount: null, valid_until: null, almost_gone: null, link: null, status: "valid", source: "radar" };
    const t = couponsPost("mercadolivre", [{ ...base, code: "MELIGARANTE35", discount: null, seen_count: 3 }, { ...base, code: "UMAVEZ10", discount: null, seen_count: 1 }])!;
    expect(t).toContain("MELIGARANTE35");
    expect(t).not.toContain("UMAVEZ10");
  });
});
