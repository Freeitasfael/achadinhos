import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// banco de mentira: guarda o que foi gravado e devolve a lista de contas combinada
const h = vi.hoisted(() => ({ rows: [] as any[], upserts: [] as any[], updates: [] as any[] }));
vi.mock("./db", () => ({
  db: { from: (t: string) => {
    const q: any = {
      select: () => q, eq: () => q, lt: () => q,
      upsert: async (v: any) => { h.upserts.push(v); return { error: null }; },
      update: (v: any) => { h.updates.push(v); return q; },
      then: (ok: any) => ok({ data: t === "ig_accounts" ? h.rows : [], error: null }),
    };
    return q;
  } },
}));

import { authorizeUrl, checkInstagram, connectAccount, parseIgJson, readSignedRequest, userFromMeta } from "./instagram";
import { decrypt, encrypt } from "./keys";
import { redact } from "./text";

const SECRET = "segredo-de-teste";
const sign = (payload: object | string, secret = SECRET) => {
  const p = Buffer.from(typeof payload === "string" ? payload : JSON.stringify(payload)).toString("base64url");
  return `${crypto.createHmac("sha256", secret).update(p).digest("base64url")}.${p}`;
};
const reply = (body: string, status = 200) => new Response(body, { status });

beforeEach(() => {
  h.rows = []; h.upserts = []; h.updates = [];
  process.env.SECRETS_KEY = "chave-de-teste"; process.env.INSTAGRAM_APP_ID = "12345"; process.env.INSTAGRAM_APP_SECRET = SECRET;
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("login unificado da Meta", () => {
  it("monta o endereço de autorização com a configuração e o state", () => {
    const u = new URL(authorizeUrl("12345", "678", "https://site.test/api/instagram/retorno", "abc"));
    expect(u.origin + u.pathname).toBe("https://www.facebook.com/dialog/oauth");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: "12345", config_id: "678", response_type: "code", state: "abc", redirect_uri: "https://site.test/api/instagram/retorno" });
    expect(u.searchParams.has("scope")).toBe(false); // com config_id a Meta não aceita scope
  });
  it("número de conta grande não perde dígitos", () => {
    expect(parseIgJson('{"user_id": 17841400000000001, "id":"9", "expires_in": 5183944}')).toEqual({ user_id: "17841400000000001", id: "9", expires_in: 5183944 });
  });
  const meta = (accounts: object[], token: object = { access_token: "acesso" }) => vi.fn(async (url: string) =>
    reply(JSON.stringify(url.includes("oauth/access_token") ? token : url.includes("assigned_instagram_accounts") ? { data: accounts } : { id: "77" })));
  it("conecta todas as contas escolhidas e guarda o acesso criptografado, sem prazo", async () => {
    const f = meta([{ id: "17841400000000001", username: "plim" }, { id: "17841400000000002", username: "outra" }]);
    vi.stubGlobal("fetch", f);
    expect(await connectAccount("codigo", "https://site.test/x")).toEqual(["plim", "outra"]);
    expect(f.mock.calls[0][0]).not.toContain(SECRET); // a chave vai no corpo, não no endereço
    const rows = h.upserts[0];
    expect(rows[0]).toMatchObject({ ig_user_id: "17841400000000001", app_user_ids: ["77"], status: "ok", token_expires_at: null });
    expect(rows).toHaveLength(2);
    expect(rows[0].token_enc).not.toContain("acesso");
    expect(decrypt(rows[0].token_enc)).toBe("acesso");
  });
  it("se a Meta mandar prazo, guarda o prazo", async () => {
    vi.stubGlobal("fetch", meta([{ id: "1", username: "plim" }], { access_token: "acesso", expires_in: 5183944 }));
    await connectAccount("codigo", "https://site.test/x");
    expect(Date.parse(h.upserts[0][0].token_expires_at)).toBeGreaterThan(Date.now() + 59 * 864e5);
  });
  it("nenhuma conta liberada: avisa e não grava nada", async () => {
    vi.stubGlobal("fetch", meta([]));
    await expect(connectAccount("codigo", "https://site.test/x")).rejects.toThrow("nenhuma conta");
    expect(h.upserts).toHaveLength(0);
  });
  it("código recusado: mostra o motivo e não grava nada", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply('{"error":{"message":"This authorization code has been used.","type":"OAuthException","code":100}}', 400)));
    await expect(connectAccount("codigo", "https://site.test/x")).rejects.toThrow("has been used");
    expect(h.upserts).toHaveLength(0);
  });
});

describe("conferência diária do acesso", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const row = (expires: string | null = null) => ({ ig_user_id: "1", token_enc: encrypt("acesso"), token_expires_at: expires, token_refreshed_at: "2026-12-01T00:00:00Z" });
  it("acesso bom: anota a conferência e o @ atual", async () => {
    h.rows = [row()];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply('{"username":"novo","id":"1"}')));
    expect(await checkInstagram(now)).toEqual({ ok: 1, lost: 0 });
    expect(h.updates[0]).toEqual({ token_refreshed_at: "2026-12-22T12:00:00.000Z", username: "novo" });
  });
  it("Meta fora do ar ou limite de pedidos: não mexe na conta", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    h.rows = [row()];
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fetch failed")));
    expect(await checkInstagram(now)).toEqual({ ok: 0, lost: 0 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply('{"error":{"message":"limit","code":4}}', 400)));
    expect(await checkInstagram(now)).toEqual({ ok: 0, lost: 0 });
    expect(h.updates).toHaveLength(0);
  });
  it("acesso recusado ou vencido: pede para reconectar", async () => {
    for (const code of [10, 100, 190, 200]) {
      h.rows = [row()]; h.updates = [];
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(`{"error":{"message":"invalid","code":${code}}}`, 400)));
      expect(await checkInstagram(now)).toEqual({ ok: 0, lost: 1 });
      expect(h.updates[0]).toEqual({ status: "reconectar" });
    }
    h.rows = [row("2026-12-20T00:00:00Z")];
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fetch failed")));
    expect((await checkInstagram(now)).lost).toBe(1);
  });
});

describe("avisos assinados da Meta", () => {
  const ok = { algorithm: "HMAC-SHA256", user_id: "77", issued_at: 1 };
  it("aceita só com a assinatura certa", () => {
    expect(readSignedRequest(sign(ok), SECRET)).toBe("77");
    expect(readSignedRequest(sign('{"algorithm":"HMAC-SHA256","user_id":17841400000000009}'), SECRET)).toBe("17841400000000009");
    expect(readSignedRequest(sign(ok, "outra"), SECRET)).toBeNull();
    expect(readSignedRequest(`${sign(ok).split(".")[0]}.${Buffer.from('{"algorithm":"HMAC-SHA256","user_id":"1"}').toString("base64url")}`, SECRET)).toBeNull();
    for (const bad of ["", ".", "abc", "a.b"]) expect(readSignedRequest(bad, SECRET)).toBeNull();
    expect(readSignedRequest(sign(ok, ""), "")).toBeNull();
  });
  it("lê os dois formatos de formulário", async () => {
    const multi = new FormData(); multi.append("signed_request", sign(ok));
    for (const body of [new URLSearchParams({ signed_request: sign(ok) }), multi])
      expect(await userFromMeta(new Request("https://site.test", { method: "POST", body }))).toBe("77");
    expect(await userFromMeta(new Request("https://site.test", { method: "POST" }))).toBeNull();
  });
  it("pedido gigante sem tamanho declarado: para de ler logo", async () => {
    let sent = 0;
    const body = new ReadableStream({ pull(c) { sent++; if (sent > 1000) c.close(); else c.enqueue(new Uint8Array(4096)); } });
    const req = new Request("https://site.test", { method: "POST", body, duplex: "half", headers: { "content-type": "application/x-www-form-urlencoded" } } as RequestInit);
    expect(await userFromMeta(req)).toBeNull();
    expect(sent).toBeLessThan(10);
  });
});

it("acesso do Instagram não aparece em mensagem de erro", () => {
  const out = redact("falhou https://graph.instagram.com/x?client_secret=abc123&access_token=IGQabc Malformed access token EAAabcdefghijk123 e fim");
  expect(out).not.toMatch(/abc123|IGQabc|EAAabc/);
  expect(out).toContain("e fim");
});
