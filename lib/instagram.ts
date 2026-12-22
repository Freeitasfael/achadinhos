/**
 * Conexão com o Instagram pelo login oficial da Meta ("Instagram API with Unified Login", o único para apps novos).
 * O painel nunca vê a senha: a pessoa entra com o Instagram ou o Facebook no site da Meta e recebemos um acesso
 * sem prazo, guardado criptografado. O robô confere todo dia se ele ainda vale (checkInstagram, no worker).
 * As permissões (ver o perfil e publicar) ficam na configuração de login do app, na Meta.
 */
import crypto from "node:crypto";
import { db } from "./db";
import { decrypt, encrypt, getKey } from "./keys";
import { redact } from "./text";

const GRAPH = "https://graph.facebook.com/v27.0";
const DAY = 864e5;
/** Erros que não passam sozinhos: conta deixou de ser profissional (10), conta fora do alcance (100), acesso cancelado (190), sem permissão (200) */
const DEAD = [10, 100, 190, 200];
export const STATE_COOKIE = "ig_state";
export const RETURN_PATH = "/api/instagram/retorno";

/** Erro com texto pronto para mostrar no painel */
export class InstagramError extends Error {
  constructor(message: string, readonly code?: number, readonly fromMeta = false) { super(message); }
}

export function authorizeUrl(appId: string, configId: string, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: appId, config_id: configId, redirect_uri: redirectUri, state,
    response_type: "code", override_default_response_type: "true",
    prompt: "login", // mostra as duas opções: entrar com o Instagram ou com o Facebook
  });
  return `https://www.facebook.com/dialog/oauth?${q}`;
}

/** Os números de conta passam do limite de inteiro do JavaScript: viram texto antes de ler o JSON */
export function parseIgJson(text: string): any {
  return JSON.parse(text.replace(/("(?:user_)?id"\s*:\s*)(\d+)/g, '$1"$2"'));
}

async function call(path: string, params: Record<string, string>, method = "GET"): Promise<any> {
  const q = new URLSearchParams(params), post = method === "POST";
  const res = await fetch(`${GRAPH}/${path}${post ? "" : `?${q}`}`, { method, body: post ? q : undefined, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  let j: any;
  try { j = parseIgJson(await res.text()); } catch { throw new InstagramError(`a Meta respondeu algo inesperado (${res.status})`); }
  if (!res.ok || j?.error) throw new InstagramError(String(j?.error?.message || `erro ${res.status}`).slice(0, 200), j?.error?.code, true);
  return j;
}

/** Troca o código da autorização pelo acesso e guarda as contas escolhidas na tela da Meta. Devolve os @ */
export async function connectAccount(code: string, redirectUri: string): Promise<string[]> {
  const [appId, secret] = await Promise.all([getKey("INSTAGRAM_APP_ID"), getKey("INSTAGRAM_APP_SECRET")]);
  if (!appId || !secret) throw new InstagramError("faltam o ID e a chave secreta do app");

  const t = await call("oauth/access_token", { client_id: appId, client_secret: secret, redirect_uri: redirectUri, code }, "POST");
  if (!t.access_token) throw new InstagramError("a Meta não enviou o acesso");
  const auth = { access_token: t.access_token };
  const [me, list] = await Promise.all([
    call("me", { fields: "id", ...auth }),
    call("me/assigned_instagram_accounts", { fields: "id,username", limit: "100", ...auth }),
  ]);
  const accounts: { id: string; username: string }[] = (list.data || []).filter((a: any) => a.id && a.username);
  if (!accounts.length) throw new InstagramError("nenhuma conta do Instagram foi liberada. Conecte de novo e escolha uma conta profissional");

  const now = new Date().toISOString();
  const { error } = await db.from("ig_accounts").upsert(accounts.map((a) => ({
    ig_user_id: a.id, username: a.username, app_user_ids: me.id ? [me.id] : [],
    token_enc: encrypt(t.access_token), token_refreshed_at: now,
    token_expires_at: Number(t.expires_in) > 0 ? new Date(Date.now() + Number(t.expires_in) * 1000).toISOString() : null,
    status: "ok", connected_at: now,
  })));
  if (error) throw new InstagramError(`não deu para guardar a conta: ${error.message}`);
  return accounts.map((a) => a.username);
}

/**
 * Confere uma vez por dia se o acesso de cada conta ainda vale. Falha passageira: tenta na próxima rodada.
 * Acesso recusado ou vencido: marca "reconectar". Devolve quantas estão boas e quantas precisam reconectar.
 */
export async function checkInstagram(now = Date.now()): Promise<{ ok: number; lost: number }> {
  const { data, error } = await db.from("ig_accounts").select("ig_user_id, token_enc, token_expires_at, token_refreshed_at")
    .eq("status", "ok").lt("token_refreshed_at", new Date(now - DAY).toISOString());
  if (error) throw new Error(error.message);
  const out = { ok: 0, lost: 0 };
  for (const a of data || []) {
    let patch: Record<string, string>;
    try {
      const me = await call(a.ig_user_id, { fields: "username", access_token: decrypt(a.token_enc) });
      patch = { token_refreshed_at: new Date(now).toISOString(), ...(me.username && { username: me.username }) };
    } catch (e) {
      const dead = (e instanceof InstagramError && DEAD.includes(e.code ?? 0)) || (a.token_expires_at && Date.parse(a.token_expires_at) <= now);
      if (!dead) { console.log("[instagram] conferência falhou, tenta de novo depois:", redact((e as Error).message)); continue; }
      patch = { status: "reconectar" };
    }
    // se a pessoa reconectou enquanto isso, o acesso novo dela fica
    const { error: e2 } = await db.from("ig_accounts").update(patch).eq("ig_user_id", a.ig_user_id).eq("token_refreshed_at", a.token_refreshed_at);
    if (e2) throw new Error(e2.message);
    if (patch.status) out.lost++; else out.ok++;
  }
  return out;
}

/** Aviso assinado da Meta: confere a assinatura com a chave secreta do app e devolve o número da pessoa (ou null) */
export function readSignedRequest(signed: string, secret: string): string | null {
  const [sig, payload] = signed.split(".", 2);
  if (!sig || !payload || !secret) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return null;
  try {
    const j = parseIgJson(Buffer.from(payload, "base64url").toString("utf8"));
    return String(j.algorithm).toUpperCase() === "HMAC-SHA256" && j.user_id ? String(j.user_id) : null;
  } catch { return null; }
}

/** Lê o corpo até o limite; passou, para de ler e devolve null (rota pública: ninguém enche a memória do servidor) */
async function readUpTo(req: Request, max: number): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Lê o aviso da Meta que chega nas rotas públicas; null = não veio da Meta */
export async function userFromMeta(req: Request): Promise<string | null> {
  const body = await readUpTo(req, 10_000).catch(() => null);
  if (!body?.length) return null;
  const form = new Response(new Uint8Array(body), { headers: { "content-type": req.headers.get("content-type") ?? "" } });
  const signed = await form.formData().then((f) => f.get("signed_request"), () => null);
  const secret = await getKey("INSTAGRAM_APP_SECRET");
  return typeof signed === "string" && secret ? readSignedRequest(signed, secret) : null;
}

/** Apaga a conta e o acesso dela. Devolve true se havia conta */
export async function removeByAppUser(userId: string): Promise<boolean> {
  const { data, error } = await db.from("ig_accounts").delete().contains("app_user_ids", [userId]).select("ig_user_id");
  if (error) throw new Error(error.message);
  return !!data?.length;
}
