import { describe, expect, it } from "vitest";
import { keywordsForRound } from "./settings";

const nk = { casa: ["a1", "a2", "a3"], moda: ["b1", "b2"], tech: ["c1", "c2", "c3", "c4"] };

describe("rodízio de palavras-chave", () => {
  it("cada coleta usa no máximo perRun palavras", () => {
    expect(keywordsForRound(nk, 0, 4)).toHaveLength(4);
  });
  it("intercala os nichos para ter variedade em cada coleta", () => {
    expect(keywordsForRound(nk, 0, 3).map(([n]) => n)).toEqual(["casa", "moda", "tech"]);
  });
  it("cobre a lista inteira em ceil(total/perRun) coletas", () => {
    const seen = new Set<string>();
    for (let r = 0; r < Math.ceil(9 / 4); r++) for (const [, k] of keywordsForRound(nk, r, 4)) seen.add(k);
    expect(seen.size).toBe(9);
  });
  it("lista menor que perRun devolve tudo", () => {
    expect(keywordsForRound({ casa: ["x"] }, 7, 8)).toEqual([["casa", "x"]]);
  });
  it("lista vazia não quebra", () => {
    expect(keywordsForRound({}, 3, 8)).toEqual([]);
  });
});
