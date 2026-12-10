import { beforeEach, describe, expect, it } from "vitest";
import { clearFails, lockedFor, MAX_FAILS, registerFail, remaining, WINDOW_MS } from "./login-limit";
import { createSession, readSession, safeNext, sameSecret } from "./session";

describe("sessão do painel", () => {
  beforeEach(() => { process.env.PANEL_PASSWORD = "senha-teste"; delete process.env.SESSION_SECRET; });

  it("aceita o cookie que ela mesma criou", async () => {
    expect(await readSession(await createSession("rafael"))).toBe("rafael");
  });
  it("recusa cookie vencido", async () => {
    const t = await createSession("rafael", 1, Date.now() - 2 * 864e5);
    expect(await readSession(t)).toBeNull();
  });
  it("recusa cookie adulterado", async () => {
    const t = await createSession("rafael");
    const [, sig] = t.split(".");
    const fake = btoa(JSON.stringify({ u: "rafael", exp: Date.now() + 1e12 })).replace(/=+$/, "");
    expect(await readSession(`${fake}.${sig}`)).toBeNull();
    expect(await readSession("lixo")).toBeNull();
    expect(await readSession(undefined)).toBeNull();
  });
  it("trocar a senha derruba as sessões", async () => {
    const t = await createSession("rafael");
    process.env.PANEL_PASSWORD = "nova-senha";
    expect(await readSession(t)).toBeNull();
  });
  it("compara senhas", async () => {
    expect(await sameSecret("abc", "abc")).toBe(true);
    expect(await sameSecret("abc", "abd")).toBe(false);
  });
  it("só redireciona para dentro do painel", () => {
    expect(safeNext("/busca?x=1")).toBe("/busca?x=1");
    expect(safeNext("https://golpe.com")).toBe("/");
    expect(safeNext("//golpe.com")).toBe("/");
    expect(safeNext("/login")).toBe("/");
  });
});

describe("limite de tentativas", () => {
  it(`bloqueia após ${MAX_FAILS} erros e libera depois de 15 min`, () => {
    const ip = "1.2.3.4", t0 = 1_000_000;
    clearFails(ip);
    for (let i = 0; i < MAX_FAILS - 1; i++) registerFail(ip, t0);
    expect(lockedFor(ip, t0)).toBe(0);
    expect(remaining(ip, t0)).toBe(1);
    registerFail(ip, t0);
    expect(lockedFor(ip, t0)).toBe(15);
    expect(lockedFor(ip, t0 + WINDOW_MS + 1)).toBe(0);
  });
});
