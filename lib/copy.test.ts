import { describe, expect, it } from "vitest";
import { validHeadline, isOldHeadline, replaceHeadline } from "./copy";

describe("chamada da IA", () => {
  it("aceita até 2 linhas sem preço", () => {
    expect(validHeadline("🍟 Fritura crocante sem óleo\nAir Fryer Electrolux 7L")).toBe(true);
  });
  it("recusa preço, link, desconto, exagero ou texto longo", () => {
    expect(validHeadline("🔥 Air Fryer por R$ 379")).toBe(false);
    expect(validHeadline("🔥 30% off na Air Fryer")).toBe(false);
    expect(validHeadline("Imperdível! Air Fryer")).toBe(false);
    expect(validHeadline("a\nb\nc")).toBe(false);
    expect(validHeadline("x".repeat(200))).toBe(false);
  });
});

describe("chamada da IA: tamanho das linhas", () => {
  it("recusa linha única longa demais", () => {
    expect(validHeadline("🎧 Chega de fio embolado e áudio fraco nas partidas: fone gamer com microfone e som estéreo com graves marcantes, conexão Tipo-C.")).toBe(false);
  });
});

describe("chamada antiga → nova", () => {
  const old = "🔥 Fone de Ouvido Gamer Tipo-C\n\nDe ~R$ 69,72~ por *R$ 29,98* (-57%)\n🛒 Shopee\n\n👉 https://x/r/a";
  it("reconhece o formato antigo", () => {
    expect(isOldHeadline(old)).toBe(true);
    expect(isOldHeadline("🎧 Chega de fio embolado!\nFone Gamer ON-1002\n\nPor *R$ 29,98*")).toBe(false);
  });
  it("troca só a chamada", () => {
    expect(replaceHeadline(old, "🎧 Som limpo no jogo\nFone Gamer ON-1002")).toBe("🎧 Som limpo no jogo\nFone Gamer ON-1002\n\nDe ~R$ 69,72~ por *R$ 29,98* (-57%)\n🛒 Shopee\n\n👉 https://x/r/a");
  });
});
