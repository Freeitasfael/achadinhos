import { describe, expect, it } from "vitest";
import { parseProductCoupon } from "./product-coupon";

describe("cupom aplicável na página do produto", () => {
  it("preço com cupom", () => {
    const c = parseProductCoupon("R$ 489 com Cupom por seguir a loja | R$489 com Cupom por seguir a loja | Ver cupons disponíveis", 529.9);
    expect(c?.price).toBe(489);
    expect(c?.text).toContain("seguir a loja");
    expect(parseProductCoupon("R$ 1561 com Cupom | R$1.561,65 com Cupom | Ver cupons", 1649)?.price).toBe(1561.65);
  });
  it("compre X e ganhe Y", () => {
    const c = parseProductCoupon("Activaste el cupón | Compre R$499 e ganhe R$30 OFF | Ver cupons disponíveis", 549.99);
    expect(c?.text).toMatch(/R\$\s30,00 OFF/);
    expect(c?.price).toBeCloseTo(519.99);
    expect(parseProductCoupon("Compre R$499 e ganhe R$30 OFF", 300)?.price).toBeUndefined();
  });
  it("sem cupom ou cupom que não baixa o preço", () => {
    expect(parseProductCoupon(null, 100)).toBeNull();
    expect(parseProductCoupon("Ver cupons disponíveis", 100)).toBeNull();
    expect(parseProductCoupon("R$ 100 com Cupom", 100)).toBeNull();
  });
});

import { addCouponToPost, couponLines } from "./product-coupon";
describe("linhas do cupom no post", () => {
  it("mostra o desconto total sobre o preço cheio", () => {
    const l = couponLines("🎟️ Com cupom na página: *R$ 489,00*", 489, 529.9, 699);
    expect(l[0]).toMatch(/\*R\$\s489,00\* \(-30% do preço cheio\)/);
    expect(l[1]).toContain("Aplicar");
  });
  it("entra antes do link e não repete", () => {
    const post = "🔥 Cafeteira\n\nPor *R$ 529,90*\n🛒 Mercado Livre\n\n👉 https://x/r/a";
    const out = addCouponToPost(post, ["🎟️ cupom", "_aplique_"]);
    expect(out).toBe("🔥 Cafeteira\n\nPor *R$ 529,90*\n🛒 Mercado Livre\n🎟️ cupom\n_aplique_\n\n👉 https://x/r/a");
    expect(addCouponToPost(out, ["🎟️ outro"])).toBe(out);
  });
});

describe("cupom com compra mínima maior que o produto", () => {
  it("não promete preço final", () => {
    const c = parseProductCoupon("Compre R$ 129 e ganhe 10% OFF | Ver cupons", 27.9);
    expect(c?.price).toBeUndefined();
    expect(c?.text).toMatch(/10% OFF\* em compras acima de R\$\s129,00/);
    expect(couponLines(c!.text, c!.price, 27.9, 64.9)[0]).toBe(c!.text);
  });
  it("seguir a loja fica no fim", () => {
    const c = parseProductCoupon("R$ 126 com Cupom por seguir a loja | R$126,90 com Cupom por seguir a loja", 136.9)!;
    expect(couponLines(c.text, c.price, 136.9, 319.9)[0]).toMatch(/\*R\$\s126,90\* \(-60% do preço cheio\) — é só seguir a loja$/);
  });
});
