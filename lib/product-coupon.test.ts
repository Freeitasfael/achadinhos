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
