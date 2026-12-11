import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { boostFrom, choicesFromHashes, mondayOf, optionsFor, resultText, spWeekday, tally } from "./poll";

const opts = [{ label: "📱 Celulares e eletrônicos", cats: ["celulares", "tech"] }, { label: "🐶 Pet", cats: ["pet"] }, { label: "💄 Beleza e perfumes", cats: ["beleza"] }];
const hash = (s: string) => crypto.createHash("sha256").update(s).digest();

describe("enquete da semana", () => {
  it("lê o voto (hash do nome da opção) de volta para o nome", () => {
    expect(choicesFromHashes([hash("🐶 Pet")], opts)).toEqual(["🐶 Pet"]);
    expect(choicesFromHashes([hash("outra")], opts)).toEqual([]);
  });
  it("apura, dá o bônus para 1º e 2º e monta o resultado", () => {
    const t = tally(opts, [{ choices: ["🐶 Pet"] }, { choices: ["🐶 Pet"] }, { choices: ["📱 Celulares e eletrônicos"] }]);
    expect(t[0].label).toBe("🐶 Pet");
    const b = boostFrom(t);
    expect(b.get("pet")).toBe(1.6);
    expect(b.get("tech")).toBe(1.3);
    expect(b.has("beleza")).toBe(false);
    expect(resultText(t)).toContain("🥇 🐶 Pet (2 votos)");
    expect(resultText(tally(opts, []))).toBeNull(); // ninguém votou: não manda resultado
  });
  it("datas em São Paulo: segunda da semana e dia da semana", () => {
    const qua = new Date("2026-12-16T15:00:00Z"); // quarta
    expect(mondayOf(qua)).toBe("2026-12-14");
    expect(spWeekday(new Date("2026-12-14T13:00:00Z"))).toBe(1);
    expect(spWeekday(new Date("2026-12-15T02:00:00Z"))).toBe(1); // 23h de segunda em SP
  });
  it("Natal só aparece em novembro e dezembro, e nunca passa de 12 opções", () => {
    expect(optionsFor(new Date("2026-12-14T13:00:00Z")).some((o) => o.label.includes("Natal"))).toBe(true);
    expect(optionsFor(new Date("2027-03-01T13:00:00Z")).some((o) => o.label.includes("Natal"))).toBe(false);
    expect(optionsFor(new Date("2026-12-14T13:00:00Z")).length).toBeLessThanOrEqual(12);
  });
});
