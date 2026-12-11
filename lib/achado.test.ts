import { describe, expect, it } from "vitest";
import { achadoHeader, DEFAULT_HOUR, discountOf, isLowestSeen, peakHour, spDay, spHour } from "./achado";

describe("achado do dia", () => {
  it("com poucos cliques usa meio-dia", () => {
    expect(peakHour([20, 20, 20], 50)).toBe(DEFAULT_HOUR);
  });
  it("com cliques suficientes pega a hora com mais cliques, só entre 9h e 21h", () => {
    const hours = [...Array(30).fill(20), ...Array(10).fill(12), ...Array(40).fill(23)];
    expect(peakHour(hours, 50)).toBe(20);
  });
  it("menor preço só com histórico de 3 dias ou mais", () => {
    const h = [{ price: 100, at: "2026-12-01T10:00" }, { price: 90, at: "2026-12-03T10:00" }, { price: 95, at: "2026-12-05T10:00" }];
    expect(isLowestSeen(89, h)).toBe(true);
    expect(isLowestSeen(91, h)).toBe(false);
    expect(isLowestSeen(10, h.slice(0, 2))).toBe(false);
  });
  it("desconto e selo", () => {
    expect(discountOf(80, 100)).toBeCloseTo(0.2);
    expect(discountOf(100, null)).toBe(0);
    expect(achadoHeader(true)).toContain("menor preço");
    expect(achadoHeader(false).startsWith("🏆 *ACHADO DO DIA*")).toBe(true);
  });
  it("hora e dia de São Paulo", () => {
    const d = new Date("2026-12-12T02:30:00Z"); // 23h30 do dia 11 em SP
    expect(spHour(d)).toBe(23);
    expect(spDay(d)).toBe("2026-12-11");
  });
});
