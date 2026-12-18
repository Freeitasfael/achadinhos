import { describe, expect, it } from "vitest";
import { AI_DAILY_MAX_DEFAULT, aiPhotoReason, countToday, dailyMax, spDayStart } from "./aiimage";
import { rankItems, strongFlags } from "./ranking";

const none = { peak: false, theme: false, strong: false, achado: false };

describe("foto com IA só onde rende", () => {
  it("post comum (fora do pico, fora do tema, fraco) vai com a foto da loja", () => {
    expect(aiPhotoReason(none)).toBeNull();
  });
  it("pico, tema, forte ou achado ganham foto", () => {
    expect(aiPhotoReason({ ...none, peak: true })).toBe("horário de pico");
    expect(aiPhotoReason({ ...none, theme: true })).toBe("tema do dia");
    expect(aiPhotoReason({ ...none, strong: true })).toBe("oferta forte");
    expect(aiPhotoReason({ ...none, achado: true })).toBe("achado do dia");
    expect(aiPhotoReason({ peak: true, theme: true, strong: true, achado: true })).toBe("achado do dia");
  });
});

describe("oferta forte marcada na fila (mesma regra do pico)", () => {
  it("barata com 50% de desconto ou nota no topo é forte; o resto não", () => {
    const items = [
      { score: 1, price: 40, listPrice: 100 }, // barata com 60% off
      { score: 1, price: 40, listPrice: 50 }, // barata, pouco desconto
      ...Array.from({ length: 7 }, () => ({ score: 2, price: 200, listPrice: null })),
      { score: 9, price: 300, listPrice: null }, // nota no topo (10 itens: só o 1º lugar)
    ];
    expect(strongFlags(items)).toEqual([true, false, ...Array(7).fill(false), true]);
  });
  it("rankItems devolve a marca de forte junto", () => {
    const r = rankItems([
      { id: "a", offerId: "a", score: 1, pin: null, price: 30, listPrice: 100 },
      { id: "b", offerId: "b", score: 1, pin: null, price: 200, listPrice: null },
      ...Array.from({ length: 7 }, (_, i) => ({ id: `c${i}`, offerId: `c${i}`, score: 2, pin: null, price: 200, listPrice: null })),
      { id: "d", offerId: "d", score: 5, pin: null, price: 200, listPrice: null },
    ], 15);
    expect(r.find((x) => x.id === "d")?.strong).toBe(true);
    expect(r.find((x) => x.id === "c0")?.strong).toBe(false);
    expect(r.find((x) => x.id === "a")?.strong).toBe(true);
    expect(r.find((x) => x.id === "b")?.strong).toBe(false);
  });
});

describe("teto diário", () => {
  it("padrão 30; aceita número do painel; 0 desliga; lixo volta ao padrão", () => {
    expect(AI_DAILY_MAX_DEFAULT).toBe(30);
    expect(dailyMax(undefined)).toBe(30);
    expect(dailyMax("")).toBe(30);
    expect(dailyMax("12")).toBe(12);
    expect(dailyMax(" 5 ")).toBe(5);
    expect(dailyMax("0")).toBe(0);
    expect(dailyMax("-3")).toBe(30);
    expect(dailyMax("abc")).toBe(30);
  });
  it("dia começa à meia-noite de São Paulo", () => {
    // 18/12 01:00 em SP = 04:00 UTC
    expect(spDayStart(new Date("2026-12-18T04:00:00Z")).toISOString()).toBe("2026-12-18T03:00:00.000Z");
    // 18/12 23:30 em SP = 19/12 02:30 UTC: ainda é dia 18 em SP
    expect(spDayStart(new Date("2026-12-19T02:30:00Z")).toISOString()).toBe("2026-12-18T03:00:00.000Z");
  });
  it("conta só as fotos de hoje (SP) e ignora as pastas", () => {
    const now = new Date("2026-12-18T15:00:00Z"); // 12h em SP
    const files = [
      { id: "1", created_at: "2026-12-18T03:00:00Z" }, // 00:00 SP de hoje: conta
      { id: "2", created_at: "2026-12-18T14:59:00Z" }, // conta
      { id: "3", created_at: "2026-12-18T02:59:59Z" }, // 23:59 de ontem em SP: não conta
      { id: null, created_at: null }, // pasta (radar, cupons, campanhas)
    ];
    expect(countToday(files, now)).toBe(2);
  });
});
