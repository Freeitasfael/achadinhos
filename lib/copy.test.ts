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

import { newBrand, spaced } from "./copy";
describe("chamada com espaço e sem marca inventada", () => {
  it("linha em branco entre a chamada e o nome", () => {
    expect(spaced("🧴 Pele irritada pedindo socorro?\nCreme Cicaplast B5+ 50g")).toBe("🧴 Pele irritada pedindo socorro?\n\nCreme Cicaplast B5+ 50g");
  });
  it("marca que não está no título é recusada", () => {
    expect(newBrand("🧴 Pele calma\nCreme Cicaplast Baume B5+ 50g La Roche-Posay", "Creme Cicaplast Baume B5+ 50g Ara2725 com Vitamina")).toBe(true);
    expect(newBrand("🧴 Pele calma\nCicaplast B5+ La Roche-Posay", "La Roche-Posay Cicaplast Baume B5+ 40ml")).toBe(false);
    expect(newBrand("🎧 Som forte\nFone Bluetooth TWS", "Fone Bluetooth TWS i12")).toBe(false);
  });
  it("chamada nova com 🔥 não é confundida com o formato antigo", () => {
    expect(isOldHeadline("🔥 Fogão potente\n\nFogão Atlas 4 bocas\n\nDe ~R$ 900~ por *R$ 700*")).toBe(false);
    expect(isOldHeadline("🔥 Fogão Atlas 4 bocas\n\nDe ~R$ 900~ por *R$ 700*")).toBe(true);
  });
});
