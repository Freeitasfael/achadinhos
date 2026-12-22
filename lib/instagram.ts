/**
 * Conexão com o Instagram pelo login oficial da Meta ("Instagram API with Instagram Login").
 * O painel nunca vê a senha: a pessoa autoriza no site do Instagram e recebemos um acesso de 60 dias,
 * guardado criptografado e renovado sozinho pelo robô (refreshInstagram, no worker).
 */
import crypto from "node:crypto";
import { db } from "./db";
import { decrypt, encrypt, getKey } from "./keys";

const GRAPH = "https://graph.instagram.com";
const SCOPES = ["instagram_business_basic", "instagram_business_content_publish"];
const PUBLISH = SCOPES[1];
const DAY = 864e5;
export const STATE_COOKIE = "ig_state";
export const RETURN_PATH = "/api/instagram/retorno";

/** Erro com texto pronto para mostrar no painel */
export class InstagramError extends Error {
  constructor(message: string, readonly code?: number, readonly fromMeta = false) { super(message); }
}

export function authorizeUrl(appId: string, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, response_type: "code", scope: SCOPES.join(","), state });
  return `https://www.instagram.com/oauth/authorize?${q}`;
}

/** Os números de conta passam do limite de inteiro do JavaScript: viram texto antes de ler o JSON */
export function parseIgJson(text: string): any {
  return JSON.parse(text.replace(/("(?:user_)?id"\s*:\s*)(\d+)/g, '$1"$2"'));
}

/** A Meta responde ora { data: [ {...} ] }, ora direto {...} */
const first = (j: any) => (Array.isArray(j?.data) ? j.data[0] ?? {} : j ?? {});

/** A resposta diz quais permissões foram dadas; se não disser, segue (a publicação avisa depois) */
export function canPublish(permissions: unknown): boolean {
  const list = Array.isArray(permissions) ? permissions : typeof permissions === "string" && permissions ? permissions.split(",") : null;
  return !list || list.map((p) => String(p).trim()).includes(PUBLISH);
}

async function call(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  let j: any;
  try { j = parseIgJson(await res.text()); } catch { throw new InstagramError(`o Instagram respondeu algo inesperado (${res.status})`); }
  if (!res.ok || j?.error || j?.error_type) {
    throw new InstagramError(String(j?.error?.message || j?.error_message || `erro ${res.status}`).slice(0, 200), j?.error?.code, true);
  }
  return first(j);
}

const expiry = (seconds: unknown) => new Date(Date.now() + (Number(seconds) > 0 ? Number(seconds) * 1000 : 60 * DAY)).toISOString();

/** Troca o código da autorização pelo acesso de 60 dias e guarda a conta. Devolve o @ */
export async function connectAccount(code: string, redirectUri: string): Promise<string> {
  const [appId, secret] = await Promise.all([getKey("INSTAGRAM_APP_ID"), getKey("INSTAGRAM_APP_SECRET")]);
  if (!appId || !secret) throw new InstagramError("faltam o ID e a chave secreta do app");

  const short = await call("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    body: new URLSearchParams({ client_id: appId, client_secret: secret, grant_type: "authorization_code", redirect_uri: redirectUri, code }),
  });
  if (!canPublish(short.permissions)) throw new InstagramError("faltou autorizar a publicação de conteúdo. Conecte de novo e deixe todas as opções marcadas");

  const long = await call(`${GRAPH}/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: secret, access_token: short.access_token })}`);
  const me = await call(`${GRAPH}/v27.0/me?${new URLSearchParams({ fields: "id,user_id,username,account_type", access_token: long.access_token })}`);
  if (!me.user_id || !me.username) throw new InstagramError("o Instagram não informou os dados da conta. Ela é profissional?");

  const now = new Date().toISOString();
  const { error } = await db.from("ig_accounts").upsert({
    ig_user_id: me.user_id, username: me.username, account_type: me.account_type ?? null,
    app_user_ids: [...new Set([short.user_id, me.id].filter(Boolean))],
    token_enc: encrypt(long.access_token), token_expires_at: expiry(long.expires_in), token_refreshed_at: now,
    status: "ok", connected_at: now,
  });
  if (error) throw new InstagramError(`não deu para guardar a conta: ${error.message}`);
  return me.username;
}

/**
 * Renova o acesso das contas a cada 7 dias (vale 60). Falha passageira: tenta na próxima rodada.
 * Acesso recusado ou vencido: marca "reconectar". Devolve quantas renovou e quantas precisam reconectar.
 */
export async function refreshInstagram(now = Date.now()): Promise<{ renewed: number; lost: number }> {
  const { data, error } = await db.from("ig_accounts").select("ig_user_id, token_enc, token_expires_at, token_refreshed_at")
    .eq("status", "ok").lt("token_refreshed_at", new Date(now - 7 * DAY).toISOString());
  if (error) throw new Error(error.message);
  const out = { renewed: 0, lost: 0 };
  for (const a of data || []) {
    let patch: Record<string, string>;
    try {
      const t = await call(`${GRAPH}/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: decrypt(a.token_enc) })}`);
      patch = { token_enc: encrypt(t.access_token), token_expires_at: expiry(t.expires_in), token_refreshed_at: new Date(now).toISOString() };
    } catch (e) {
      const dead = (e instanceof InstagramError && e.code === 190) || Date.parse(a.token_expires_at) <= now;
      if (!dead) { console.log("[instagram] renovação falhou, tenta de novo depois:", (e as Error).message); continue; }
      patch = { status: "reconectar" };
    }
    // se a pessoa reconectou enquanto isso, o acesso novo dela fica
    const { error: e2 } = await db.from("ig_accounts").update(patch).eq("ig_user_id", a.ig_user_id).eq("token_refreshed_at", a.token_refreshed_at);
    if (e2) throw new Error(e2.message);
    if (patch.status) out.lost++; else out.renewed++;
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
