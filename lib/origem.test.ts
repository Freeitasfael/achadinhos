import { describe, expect, it } from "vitest";
import { normalizeOrigem, porOrigem } from "./origem";

describe("origem da página do grupo", () => {
  it("limpa o parâmetro", () => {
    expect(normalizeOrigem("insta")).toBe("insta");
    expect(normalizeOrigem("Insta Stories!")).toBe("insta-stories");
    expect(normalizeOrigem("Indicação")).toBe("indicacao");
    expect(normalizeOrigem("grupo_do_zé")).toBe("grupo_do_ze");
    expect(normalizeOrigem("<script>alert(1)</script>")).toBe("scriptalert1script");
    expect(normalizeOrigem("a".repeat(50))).toHaveLength(30);
  });
  it("sem parâmetro vira direto", () => {
    expect(normalizeOrigem(null)).toBe("direto");
    expect(normalizeOrigem("")).toBe("direto");
    expect(normalizeOrigem("   ")).toBe("direto");
    expect(normalizeOrigem("!!!")).toBe("direto");
  });
  it("conta pessoas, toques em Entrar e taxa", () => {
    const at = "2026-12-18T12:00:00Z";
    const r = porOrigem([
      { at, kind: "visita", origem: "insta", visitor: "a" },
      { at, kind: "visita", origem: "insta", visitor: "a" },
      { at, kind: "visita", origem: "insta", visitor: "b" },
      { at, kind: "entrar", origem: "insta", visitor: "a" },
      { at, kind: "entrar", origem: "insta", visitor: "a" },
      { at, kind: "visita", origem: "status", visitor: "c" },
      { at: "2026-01-01T00:00:00Z", kind: "visita", origem: "velho", visitor: "d" },
    ], "2026-12-01T00:00:00Z");
    expect(r).toEqual([
      { origem: "insta", pessoas: 2, entrar: 1, taxa: 50 },
      { origem: "status", pessoas: 1, entrar: 0, taxa: 0 },
    ]);
  });
});
