import { describe, expect, it } from "vitest";
import { earnScore } from "./score";

const now = Date.parse("2026-12-11T12:00:00Z");
const base = { price: 100, createdAt: "2026-12-11T10:00:00Z" };

describe("nota de quanto rende", () => {
  it("comissão maior rende mais", () => {
    expect(earnScore({ ...base, commissionRate: 0.16 }, 0.08, now)).toBeGreaterThan(earnScore({ ...base, commissionRate: 0.05 }, 0.08, now));
  });
  it("produto caro não sufoca o barato: 30x o preço dá menos de 3x a nota", () => {
    const iphone = earnScore({ ...base, price: 3600, commissionRate: 0.05 }, 0.08, now);
    const fone = earnScore({ ...base, price: 120, commissionRate: 0.05 }, 0.08, now);
    expect(iphone / fone).toBeLessThan(3);
    expect(iphone).toBeGreaterThan(fone);
  });
  it("barato com comissão alta e bom desconto passa na frente de caro com comissão baixa", () => {
    const barato = earnScore({ ...base, price: 40, listPrice: 80, commissionRate: 0.16 }, 0.08, now);
    const caro = earnScore({ ...base, price: 3000, listPrice: 3300, commissionRate: 0.05 }, 0.08, now);
    expect(barato).toBeGreaterThan(caro);
  });
  it("o que o grupo clica mais e desconto maior sobem a nota", () => {
    expect(earnScore({ ...base, clickWeight: 1.8 }, 0.08, now)).toBeGreaterThan(earnScore(base, 0.08, now));
    expect(earnScore({ ...base, listPrice: 200 }, 0.08, now)).toBeGreaterThan(earnScore({ ...base, listPrice: 110 }, 0.08, now));
  });
  it("produto mais velho na fila perde força", () => {
    expect(earnScore({ ...base, createdAt: "2026-12-09T10:00:00Z" }, 0.08, now)).toBeLessThan(earnScore(base, 0.08, now));
  });
});
