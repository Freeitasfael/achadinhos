/**
 * Sessão do painel: cookie assinado com HMAC-SHA256 (Web Crypto: roda no middleware e no servidor).
 * Formato: base64url({"u":usuário,"exp":ms}) + "." + base64url(assinatura)
 * A chave deriva de SESSION_SECRET (se existir) + PANEL_PASSWORD: trocar a senha derruba todas as sessões.
 */
export const SESSION_COOKIE = "ach_sess";
export const SESSION_DAYS = 30;

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export const authEnabled = () => !!process.env.PANEL_PASSWORD;
export const panelUser = () => (process.env.PANEL_USER || "").trim();

async function key(): Promise<CryptoKey> {
  const secret = `${process.env.SESSION_SECRET || ""}|${process.env.PANEL_PASSWORD || ""}|achadinhos-sessao`;
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function createSession(user: string, days = SESSION_DAYS, now = Date.now()): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ u: user, exp: now + days * 864e5 })));
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

/** Devolve o usuário se o cookie é válido e não venceu; senão null */
export async function readSession(token: string | undefined, now = Date.now()): Promise<string | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await key(), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const { u, exp } = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    return typeof u === "string" && typeof exp === "number" && exp > now ? u : null;
  } catch { return null; }
}

/** Comparação em tempo constante (não revela quantos caracteres da senha acertaram) */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Só aceita voltar para uma página do próprio painel (evita redirecionar para outro site) */
export function safeNext(next: unknown): string {
  const n = typeof next === "string" ? next : "";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") && !n.startsWith("/login") ? n : "/";
}
