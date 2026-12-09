import { describe, expect, it } from "vitest";
import { repostBlockReason } from "./repost";

const now = new Date("2026-12-09T12:00:00Z").getTime();
const daysAgo = (d: number) => new Date(now - d * 864e5).toISOString();

describe("regra de repetição", () => {
  it("produto nunca postado pode postar", () => {
    expect(repostBlockReason({ price: 100, now })).toBeNull();
  });
  it("preço subiu: nunca repete, nem depois de muitos dias", () => {
    expect(repostBlockReason({ price: 110, lastPostedPrice: 100, lastPostedAt: daysAgo(30), now })).toMatch(/mais caro/);
  });
  it("mesmo preço: só depois de 3 dias", () => {
    expect(repostBlockReason({ price: 100, lastPostedPrice: 100, lastPostedAt: daysAgo(2), now })).toMatch(/mesmo preço/);
    expect(repostBlockReason({ price: 100, lastPostedPrice: 100, lastPostedAt: daysAgo(3.1), now })).toBeNull();
  });
  it("preço caiu: pode repetir depois de 1 dia", () => {
    expect(repostBlockReason({ price: 90, lastPostedPrice: 100, lastPostedAt: daysAgo(0.5), now })).toMatch(/caiu/);
    expect(repostBlockReason({ price: 90, lastPostedPrice: 100, lastPostedAt: daysAgo(1.2), now })).toBeNull();
  });
  it("centavos de arredondamento contam como mesmo preço", () => {
    expect(repostBlockReason({ price: 99.999, lastPostedPrice: 100, lastPostedAt: daysAgo(1), now })).toMatch(/mesmo preço/);
  });
  it("já na fila: não entra de novo", () => {
    expect(repostBlockReason({ price: 50, alreadyQueued: true, now })).toMatch(/fila/);
  });
});
