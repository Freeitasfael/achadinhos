import { describe, expect, it } from "vitest";
import { activeThemes, mixedKeywords, seasonalKeywords } from "./season";

const at = (iso: string) => new Date(iso + "T15:00:00-03:00");
const niche: [string, string][] = [["casa", "organizador"], ["tech", "fone"], ["pet", "coleira"], ["moda", "meia"], ["games", "controle"]];

describe("sazonalidade", () => {
  it("dezembro tem Natal, Réveillon e verão", () => {
    expect(activeThemes(at("2026-12-22")).map((t) => t.id)).toEqual(["natal", "reveillon", "verao"]);
  });
  it("janeiro tem verão e volta às aulas, e Natal já saiu", () => {
    const ids = activeThemes(at("2027-01-15")).map((t) => t.id);
    expect(ids).toContain("aulas"); expect(ids).toContain("verao"); expect(ids).not.toContain("natal");
  });
  it("intercala os temas ativos", () => {
    expect(seasonalKeywords(at("2026-12-10")).slice(0, 2).map(([t]) => t)).toEqual(["natal", "natal"]);
    expect(seasonalKeywords(at("2026-12-22")).slice(0, 3).map(([t]) => t)).toEqual(["natal", "reveillon", "verao"]);
  });
});

describe("mistura da coleta", () => {
  it("8 buscas: 3 dia a dia, 2 estação, 1 premium, 2 nichos", () => {
    const k = mixedKeywords(niche, 0, 8, at("2026-12-10"));
    expect(k.filter(([n]) => n === "dia_a_dia")).toHaveLength(3);
    expect(k.filter(([n]) => n === "natal")).toHaveLength(2);
    expect(k.filter(([n]) => n === "premium")).toHaveLength(1);
    expect(k.filter(([n]) => ["casa", "tech", "pet", "moda", "games"].includes(n))).toHaveLength(2);
  });
  it("2 buscas: alterna dia a dia e estação, sempre 1 nicho", () => {
    const a = mixedKeywords(niche, 0, 2, at("2026-12-10")).map(([n]) => n);
    const b = mixedKeywords(niche, 1, 2, at("2026-12-10")).map(([n]) => n);
    expect(a[0]).toBe("dia_a_dia"); expect(b[0]).toBe("natal");
    expect(a).toHaveLength(2); expect(b).toHaveLength(2);
  });
  it("roda pelas listas a cada coleta", () => {
    expect(mixedKeywords(niche, 0, 8, at("2026-12-10"))).not.toEqual(mixedKeywords(niche, 1, 8, at("2026-12-10")));
  });
});

import { cleanSeasonalTitle } from "./season";
describe("título sem data fora de época", () => {
  const dez = new Date("2026-12-10T15:00:00Z"), ago = new Date("2026-08-01T15:00:00Z");
  it("tira Dia dos Pais em dezembro", () => {
    expect(cleanSeasonalTitle("Chinelo Bandeirinha Original Sandalia De Dedo Unissex Verão. Presente para o Dia dos Pais", dez))
      .toBe("Chinelo Bandeirinha Original Sandalia De Dedo Unissex Verão");
    expect(cleanSeasonalTitle("Carteira Masculina Couro Presente Dia dos Pais", dez)).toBe("Carteira Masculina Couro");
  });
  it("mantém na época certa", () => {
    expect(cleanSeasonalTitle("Carteira Masculina Couro - Presente Dia dos Pais", ago)).toContain("Dia dos Pais");
    expect(cleanSeasonalTitle("Pisca Pisca Natal 100 Leds", dez)).toContain("Natal");
  });
  it("não mexe em título sem data", () => {
    expect(cleanSeasonalTitle("Fone Bluetooth JBL Tune 520", dez)).toBe("Fone Bluetooth JBL Tune 520");
  });
});

describe("tema do dia na coleta", () => {
  const tema: [string, string][] = ["tenis", "sandalia", "chinelo", "bota", "sapatenis"].map((k) => ["calcados", k]);
  it("8 buscas: 3 do tema e o total continua 8", () => {
    for (let r = 0; r < 10; r++) {
      const k = mixedKeywords(niche, r, 8, at("2026-12-10"), tema);
      expect(k.length).toBeLessThanOrEqual(8);
      expect(k.filter(([n]) => n === "calcados")).toHaveLength(3);
    }
  });
  it("2 buscas (Mercado Livre): 1 do tema a cada 2 coletas, nunca mais que 2", () => {
    const a = mixedKeywords(niche, 0, 2, at("2026-12-10"), tema), b = mixedKeywords(niche, 1, 2, at("2026-12-10"), tema);
    expect(a.length).toBeLessThanOrEqual(2); expect(b.length).toBeLessThanOrEqual(2);
    expect(a.filter(([n]) => n === "calcados")).toHaveLength(1);
    expect(b.filter(([n]) => n === "calcados")).toHaveLength(0);
  });
  it("roda pelas palavras do tema", () => {
    const words = new Set(Array.from({ length: 4 }, (_, r) => mixedKeywords(niche, r, 8, at("2026-12-10"), tema)
      .filter(([n]) => n === "calcados").map(([, k]) => k)).flat());
    expect(words.size).toBe(5);
  });
  it("sem tema, igual a antes", () => {
    expect(mixedKeywords(niche, 3, 8, at("2026-12-10"), [])).toEqual(mixedKeywords(niche, 3, 8, at("2026-12-10")));
  });
});
