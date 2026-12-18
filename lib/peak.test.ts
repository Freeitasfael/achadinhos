import { describe, expect, it } from "vitest";
import { isPeak, isStrong, OFF_PEAK_HOLD, PEAK_BOOST, peakFactor, strongCut } from "./peak";
import { dayAdjust, THEME_BOOST } from "./ranking";

describe("horário de pico", () => {
  it("pico às 12h e das 20h às 22h59", () => {
    expect([11, 12, 13, 19, 20, 21, 22, 23].map(isPeak)).toEqual([false, true, false, false, true, true, true, false]);
  });

  it("oferta forte: até R$ 50 com 50% de desconto, ou nota no topo", () => {
    const cut = strongCut([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]); // 10% de 10 = só a melhor
    expect(cut).toBe(10);
    expect(isStrong({ price: 39.9, listPrice: 89.9 }, 1, cut)).toBe(true);
    expect(isStrong({ price: 39.9, listPrice: 59.9 }, 1, cut)).toBe(false); // só 33%
    expect(isStrong({ price: 120, listPrice: 400 }, 1, cut)).toBe(false); // caro
    expect(isStrong({ price: 120, listPrice: null }, 10, cut)).toBe(true); // nota no topo
    expect(strongCut([])).toBe(Infinity);
  });

  it("forte sobe no pico e é guardada fora dele; as outras não mudam", () => {
    expect(peakFactor(true, 21)).toBe(PEAK_BOOST);
    expect(peakFactor(true, 14)).toBe(OFF_PEAK_HOLD);
    expect(peakFactor(false, 21)).toBe(1);
    expect(PEAK_BOOST).toBeGreaterThan(1); expect(OFF_PEAK_HOLD).toBeLessThan(1);
  });

  it("nota final junta tema e pico", () => {
    const items = [
      { score: 1, price: 30, listPrice: 80, theme: false }, // forte (barata com 62%)
      { score: 1, price: 200, listPrice: 220, theme: true }, // do tema
      { score: 1, price: 200, listPrice: 220, theme: false },
      ...Array.from({ length: 40 }, () => ({ score: 2, price: 100, theme: false })), // as 10% melhores ficam aqui
    ];
    const [forte, tema, normal] = dayAdjust(items, 21);
    expect(forte).toBeCloseTo(PEAK_BOOST); expect(tema).toBeCloseTo(THEME_BOOST); expect(normal).toBeCloseTo(1);
    const [forteTarde] = dayAdjust(items, 15);
    expect(forteTarde).toBeCloseTo(OFF_PEAK_HOLD);
  });
});
