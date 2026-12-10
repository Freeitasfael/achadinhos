import { describe, expect, it } from "vitest";
import { deviceOf, formatPhone, isBot, linkForGroup, phoneOf, priceBand, weightsFrom } from "./track";

describe("rastreio", () => {
  it("põe o grupo no link do post", () => {
    const t = "🔥 Fone\n\n👉 https://x.onrender.com/r/fone-gamer-a1";
    expect(linkForGroup(t, 3)).toBe("🔥 Fone\n\n👉 https://x.onrender.com/r/fone-gamer-a1?g=3");
    expect(linkForGroup(t, null)).toBe(t);
  });
  it("não conta prévia de link do WhatsApp", () => {
    expect(isBot("WhatsApp/2.23.20.0 A")).toBe(true);
    expect(isBot("facebookexternalhit/1.1")).toBe(true);
    expect(isBot("Mozilla/5.0 (Linux; Android 14; SM-A145M) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36")).toBe(false);
  });
  it("aparelho", () => {
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)")).toBe("iphone");
    expect(deviceOf("Mozilla/5.0 (Linux; Android 14)")).toBe("android");
  });
  it("número", () => {
    expect(phoneOf("5511999998888@s.whatsapp.net")).toBe("5511999998888");
    expect(phoneOf("12345@lid")).toBe(null);
    expect(formatPhone("5511999998888")).toBe("+55 11 99999-8888");
  });
  it("faixa de preço", () => { expect(priceBand(49.9)).toBe("R$ 30 a 80"); });
  it("pesos: quem converte mais ganha espaço, com pouca informação fica perto de 1", () => {
    const w = weightsFrom([{ key: "cozinha", posts: 40, clicks: 80 }, { key: "pet", posts: 40, clicks: 8 }, { key: "novo", posts: 1, clicks: 0 }]);
    const by = Object.fromEntries(w.map((r) => [r.key, r.weight]));
    expect(by.cozinha).toBeGreaterThan(1.3);
    expect(by.pet).toBeLessThan(0.7);
    expect(by.novo).toBeGreaterThan(0.8);
  });
});
