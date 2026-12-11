import { describe, expect, it } from "vitest";
import { cleanSecret, redact } from "./text";

describe("chaves nunca aparecem", () => {
  it("esconde chave em mensagem de erro", () => {
    const msg = 'Headers.append: "Bearer sk-proj-AbCdEf123456_xyz\nEVOLUTION_INSTANCE=x" is an invalid header value.';
    const out = redact(msg);
    expect(out).not.toContain("sk-proj-AbCdEf");
    expect(out).toContain("[chave escondida]");
    expect(redact("chave AIzaSyAbcdefghij1234567 errada")).not.toContain("AIzaSy");
    expect(redact("sem chave aqui")).toBe("sem chave aqui");
  });
  it("chave com outra variável grudada: fica só a chave", () => {
    expect(cleanSecret("  sk-proj-abc123 \nEVOLUTION_INSTANCE=achadinhos")).toBe("sk-proj-abc123");
    expect(cleanSecret("sk-ant-xyz")).toBe("sk-ant-xyz");
  });
});
