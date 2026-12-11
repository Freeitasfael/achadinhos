import { describe, expect, it } from "vitest";
import { classify, filterFrom, filterReason, isDefault, simulate, wouldPass, DEFAULT_FILTER, type SimRow } from "./offer-filter";

const row = (o: Partial<SimRow>): SimRow => ({ status: "rejected", trust_score: 60, trust_reasons: [], price: 100, list_price: 150, marketplace: "mercadolivre", free_shipping: true, ...o });

describe("filtro das ofertas", () => {
  it("padrão = antigolpe puro", () => {
    expect(isDefault(filterFrom({}, 70))).toBe(true);
    expect(isDefault(filterFrom({ minDiscount: 20 }, 70))).toBe(false);
  });
  it("desconto, preço e frete", () => {
    const f = filterFrom({ minDiscount: 40, maxPrice: 80, freeShippingOnly: true }, 70);
    expect(filterReason({ price: 100, listPrice: 150, marketplace: "shopee" }, f)).toMatch(/desconto de 33%/);
    expect(filterReason({ price: 100, listPrice: 200, marketplace: "shopee" }, f)).toMatch(/acima de R\$ 80/);
    expect(filterReason({ price: 50, listPrice: 100, marketplace: "mercadolivre", freeShipping: false }, f)).toBe("filtro: sem frete grátis");
    expect(filterReason({ price: 50, listPrice: 100, marketplace: "shopee" }, f)).toBeNull(); // Shopee não informa frete
  });
  it("golpe e repetido nunca passam, nem com 'passa tudo'", () => {
    const tudo = filterFrom({}, 0);
    expect(wouldPass(row({ status: "blocked", trust_score: 90 }), tudo)).toBe(false);
    expect(wouldPass(row({ trust_reasons: ["já está na fila esperando envio"] }), tudo)).toBe(false);
    expect(wouldPass(row({ trust_score: 30 }), tudo)).toBe(true);
  });
  it("simulação conta quem entra e quem sai", () => {
    const rows = [row({ trust_score: 75 }), row({ trust_score: 65 }), row({ trust_score: 75, price: 300, list_price: 310 })];
    const s = simulate(rows, DEFAULT_FILTER, filterFrom({ minDiscount: 20 }, 60));
    expect(s).toMatchObject({ before: 2, after: 2, gained: [1], lost: [2] });
  });
  it("classifica o porquê", () => {
    expect(classify({ status: "blocked", trust_score: 0, trust_reasons: [] }, 70)).toBe("golpe");
    expect(classify({ status: "rejected", trust_score: 80, trust_reasons: ["já postado nos últimos 3 dias"] }, 70)).toBe("repetido");
    expect(classify({ status: "rejected", trust_score: 80, trust_reasons: ["filtro: sem frete grátis"] }, 70)).toBe("filtro");
    expect(classify({ status: "rejected", trust_score: 55, trust_reasons: ["- loja nota baixa"] }, 70)).toBe("nota");
    expect(classify({ status: "sent", trust_score: 85, trust_reasons: [] }, 70)).toBe("ok");
    expect(classify({ status: "rejected", trust_score: 85, trust_reasons: [] }, 70)).toBe("outro");
  });
});
