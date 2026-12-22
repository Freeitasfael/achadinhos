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

import { authorizeUrl, canPublish, connectAccount, parseIgJson, readSignedRequest, refreshInstagram, userFromMeta } from "./instagram";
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

describe("login do Instagram", () => {
  it("monta o endereço de autorização com as duas permissões e o state", () => {
    const u = new URL(authorizeUrl("12345", "https://site.test/api/instagram/retorno", "abc"));
    expect(u.origin + u.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(u.searchParams.get("redirect_uri")).toBe("https://site.test/api/instagram/retorno");
    expect(u.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish");
    expect(u.searchParams.get("state")).toBe("abc");
  });
  it("número de conta grande não perde dígitos", () => {
    expect(parseIgJson('{"user_id": 17841400000000001, "id":"9", "expires_in": 5183944}')).toEqual({ user_id: "17841400000000001", id: "9", expires_in: 5183944 });
  });
  it("percebe quando a publicação não foi autorizada", () => {
    expect(canPublish("instagram_business_basic,instagram_business_content_publish")).toBe(true);
    expect(canPublish(["instagram_business_basic"])).toBe(false);
    expect(canPublish(undefined)).toBe(true);
  });
  it("conecta e guarda o acesso criptografado (resposta com ou sem data)", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(reply('{"data":[{"access_token":"curto","user_id":17841400000000009,"permissions":"instagram_business_basic,instagram_business_content_publish"}]}'))
      .mockResolvedValueOnce(reply('{"access_token":"longo","token_type":"bearer","expires_in":5183944}'))
      .mockResolvedValueOnce(reply('{"id":"77","user_id":"17841400000000001","username":"plim","account_type":"Business"}')));
    expect(await connectAccount("codigo", "https://site.test/x")).toBe("plim");
    const row = h.upserts[0];
    expect(row).toMatchObject({ ig_user_id: "17841400000000001", app_user_ids: ["17841400000000009", "77"], status: "ok" });
    expect(row.token_enc).not.toContain("longo");
    expect(decrypt(row.token_enc)).toBe("longo");
  });
  it("código recusado: mostra o motivo e não grava nada", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply('{"error_type":"OAuthException","code":400,"error_message":"code was already used"}', 400)));
    await expect(connectAccount("codigo", "https://site.test/x")).rejects.toThrow("already used");
    expect(h.upserts).toHaveLength(0);
  });
});

describe("renovação do acesso", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const row = (expires = "2027-01-30T00:00:00Z") => ({ ig_user_id: "1", token_enc: encrypt("velho"), token_expires_at: expires, token_refreshed_at: "2026-12-01T00:00:00Z" });
  it("guarda o acesso novo", async () => {
    h.rows = [row()];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply('{"access_token":"novo","expires_in":5183944}')));
    expect(await refreshInstagram(now)).toEqual({ renewed: 1, lost: 0 });
    expect(decrypt(h.updates[0].token_enc)).toBe("novo");
  });
  it("Instagram fora do ar: não mexe na conta", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    h.rows = [row()];
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fetch failed")));
    expect(await refreshInstagram(now)).toEqual({ renewed: 0, lost: 0 });
    expect(h.updates).toHaveLength(0);
  });
  it("acesso recusado ou vencido: pede para reconectar", async () => {
    h.rows = [row()];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply('{"error":{"message":"invalid token","code":190}}', 400)));
    expect(await refreshInstagram(now)).toEqual({ renewed: 0, lost: 1 });
    expect(h.updates[0]).toEqual({ status: "reconectar" });
    h.rows = [row("2026-12-20T00:00:00Z")];
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fetch failed")));
    expect((await refreshInstagram(now)).lost).toBe(1);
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
  const out = redact("falhou https://graph.instagram.com/x?client_secret=abc123&access_token=IGQabc e fim");
  expect(out).not.toMatch(/abc123|IGQabc/);
  expect(out).toContain("e fim");
});
