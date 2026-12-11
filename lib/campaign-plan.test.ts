import { describe, expect, it } from "vitest";
import { linkFromPost, parseTimes, slotsFor } from "./campaign-plan";
import { decrypt, encrypt } from "./keys";
import { extractJson } from "./ai";
import crypto from "node:crypto";

describe("campanhas com IA", () => {
  it("horários: aceita 19h, 12:00 e tira repetidos", () => {
    expect(parseTimes("19h, 12:00, 19:00, 20:30, 8")).toEqual(["08:00", "12:00", "19:00"]);
    expect(parseTimes("xx")).toEqual([]);
  });
  it("monta os horários de cada dia no horário de Brasília", () => {
    const s = slotsFor("2026-12-12", 2, ["19:00", "12:00"]);
    expect(s.map((x) => `${x.date} ${x.time}`)).toEqual(["2026-12-12 12:00", "2026-12-12 19:00", "2026-12-13 12:00", "2026-12-13 19:00"]);
    expect(s[1].iso).toBe("2026-12-12T22:00:00.000Z");
  });
  it("lê o JSON da IA mesmo dentro de ```json", () => {
    expect(extractJson<{ a: number }[]>("aqui está:\n```json\n[{\"a\":1}]\n```")).toEqual([{ a: 1 }]);
    expect(extractJson<{ a: number }>("{\"a\":2}")).toEqual({ a: 2 });
  });
  it("pega o link curto do post do produto", () => {
    expect(linkFromPost("Por *R$ 10*\n👉 https://x.onrender.com/r/tenis-ab")).toBe("https://x.onrender.com/r/tenis-ab");
    expect(linkFromPost(null)).toBeUndefined();
  });
});

describe("chaves guardadas criptografadas", () => {
  it("embaralha e desembaralha; com outra chave não abre", () => {
    const k = crypto.randomBytes(32), other = crypto.randomBytes(32);
    const blob = encrypt("sk-segredo-123", k);
    expect(blob).not.toContain("segredo");
    expect(decrypt(blob, k)).toBe("sk-segredo-123");
    expect(() => decrypt(blob, other)).toThrow();
  });
});
