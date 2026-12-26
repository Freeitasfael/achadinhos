/**
 * Chaves e configurações das integrações (lojas e IA), editáveis no painel (Configurações → Integrações).
 * - Guardadas no banco CRIPTOGRAFADAS (AES-256-GCM). A chave da criptografia vem de SECRETS_KEY ou,
 *   se não existir, da chave de serviço do Supabase (que nunca fica no banco).
 * - Sem valor no painel, vale o .env (o jeito antigo continua funcionando).
 * - O painel nunca mostra a chave de volta: só "configurada" e os 4 últimos caracteres.
 */
import crypto from "node:crypto";
import { db } from "./db";
import { cleanSecret } from "./text";

/** Tudo o que pode ser configurado no painel (nome = mesmo nome da variável do .env) */
/** segredos: guardados criptografados e nunca mostrados de volta */
export const SECRET_NAMES = ["SHOPEE_SECRET", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "INSTAGRAM_APP_SECRET"] as const;
/** não são segredo (etiqueta aparece em todo link): ficam visíveis no painel */
export const SETTING_NAMES = ["ML_TAG", "SHOPEE_APP_ID", "AMAZON_TAG", "TEXT_PROVIDER", "TEXT_MODEL", "IMAGE_PROVIDER", "IMAGE_MODEL", "COPY_AI", "AI_IMAGES", "AI_IMAGES_DAILY_MAX", "INSTAGRAM_APP_ID", "INSTAGRAM_CONFIG_ID", "CONTACT_EMAIL"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];
export type SettingName = (typeof SETTING_NAMES)[number];
type Name = SecretName | SettingName;
const isSecret = (n: string) => (SECRET_NAMES as readonly string[]).includes(n);

function cipherKey(): Buffer {
  const base = process.env.SECRETS_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base) throw new Error("sem SECRETS_KEY/SUPABASE_SERVICE_ROLE_KEY para proteger as chaves");
  return crypto.createHash("sha256").update(`achadinhos-chaves|${base}`).digest();
}

export function encrypt(plain: string, key = cipherKey()): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}
export function decrypt(blob: string, key = cipherKey()): string {
  const [iv, tag, enc] = blob.split(".").map((p) => Buffer.from(p, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

let cache: { at: number; map: Map<string, string> } | null = null;
async function load(): Promise<Map<string, string>> {
  if (cache && Date.now() - cache.at < 60_000) return cache.map;
  const map = new Map<string, string>();
  const { data, error } = await db.from("integration_keys").select("name, value");
  // banco falhou: mantém o que já valia. Sem isto, tudo voltava ao .env (ex.: religava as fotos com IA pagas)
  if (error) throw new Error(`chaves do painel: ${error.message}`);
  for (const r of data || []) {
    try { map.set(r.name, isSecret(r.name) ? decrypt(r.value) : r.value); } catch { /* chave da criptografia mudou: ignora */ }
  }
  cache = { at: Date.now(), map };
  return map;
}

/** Valor da configuração: painel primeiro, depois .env */
export async function getKey(name: Name): Promise<string | undefined> {
  const v = (await load().catch(() => new Map<string, string>())).get(name);
  const out = v || process.env[name] || undefined;
  return out && isSecret(name) ? cleanSecret(out) : out;
}

/** Guarda (ou apaga, com valor vazio) uma configuração do painel */
export async function setKey(name: Name, value: string) {
  const v = value.trim();
  if (!v) await db.from("integration_keys").delete().eq("name", name);
  else await db.from("integration_keys").upsert({ name, value: isSecret(name) ? encrypt(v) : v, updated_at: new Date().toISOString() });
  cache = null;
  await applyKeysToEnv().catch(() => {});
}

/** Para o painel: de onde vem cada chave e o final dela (nunca a chave inteira) */
export async function keyStatus(): Promise<Record<string, { source: "painel" | "env" | "nenhum"; hint?: string; value?: string }>> {
  const map = await load().catch(() => new Map<string, string>());
  const out: Record<string, { source: "painel" | "env" | "nenhum"; hint?: string; value?: string }> = {};
  for (const n of [...SECRET_NAMES, ...SETTING_NAMES]) {
    const v = map.get(n) || process.env[n];
    const source = map.get(n) ? "painel" : process.env[n] ? "env" : "nenhum";
    out[n] = isSecret(n) ? { source, hint: v ? `…${v.slice(-4)}` : undefined } : { source, value: v };
  }
  return out;
}

/** Limpa o cache (depois de salvar no painel, o robô usa em até 1 min) */
export function clearKeyCache() { cache = null; }

/**
 * Copia as chaves do painel para a memória do robô (process.env), para todo o sistema usar sem mudar cada parte.
 * Apagou no painel → volta o valor original do .env. Roda ao ligar e a cada minuto (e logo depois de salvar).
 */
const ORIGINAL_KEY = "__achadinhosEnvOriginal";
export async function applyKeysToEnv() {
  const g = globalThis as typeof globalThis & { [ORIGINAL_KEY]?: Record<string, string | undefined> };
  const original = (g[ORIGINAL_KEY] ??= Object.fromEntries([...SECRET_NAMES, ...SETTING_NAMES].map((n) => [n, process.env[n]])));
  cache = null;
  const map = await load();
  for (const n of [...SECRET_NAMES, ...SETTING_NAMES]) {
    const raw = map.get(n) || original[n];
    const v = raw && isSecret(n) ? cleanSecret(raw) : raw; // chave com sujeira grudada (ex.: outra variável do .env)
    if (v) process.env[n] = v; else delete process.env[n];
  }
}
