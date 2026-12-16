import crypto from "node:crypto";
import { db } from "@/lib/db";
import { clientIp, deviceOf, isBot } from "@/lib/track";

const YEAR = 60 * 60 * 24 * 365;

/**
 * Destino de cada link guardado na memória (o destino não muda depois de criado; expira em 1 h por segurança).
 * Assim o clique não espera o banco: só o 1º clique de cada link consulta.
 */
const CACHE_MS = 60 * 60_000;
const MAX_CACHE = 5000;
type G = typeof globalThis & { __shortLinks?: Map<string, { url: string; at: number }> };
const cache = ((globalThis as G).__shortLinks ??= new Map());

async function targetOf(code: string): Promise<string | null> {
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.url;
  const { data } = await db.from("short_links").select("target_url").eq("code", code).maybeSingle();
  if (!data?.target_url) return null;
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!); // tira o mais antigo
  cache.set(code, { url: data.target_url, at: Date.now() });
  return data.target_url;
}

/** Grava o clique (grupo, aparelho, visitante anônimo, IP até virar cidade). Roda depois do redirecionamento. */
async function saveClick(code: string, req: Request, visitor: string) {
  const ua = req.headers.get("user-agent");
  const g = Number(new URL(req.url).searchParams.get("g")) || null;
  const bot = isBot(ua);
  const group = g ? (await db.from("groups").select("id").eq("num", g).maybeSingle()).data : null;
  const { error } = await db.from("clicks").insert({
    code, user_agent: ua, group_id: group?.id ?? null, visitor, device: deviceOf(ua), bot,
    ip: bot ? null : clientIp(req.headers), geo_status: bot ? "skip" : "pending",
  });
  if (error) console.log("[clique] não gravou:", error.message);
}

/** Link curto: redireciona na hora e registra o clique logo em seguida */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const target = await targetOf(code);
  if (!target) return new Response("Link não encontrado", { status: 404 });

  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)v=([\w-]{8,40})/)?.[1];
  const visitor = cookie || crypto.randomUUID();
  // o servidor fica sempre ligado (server.ts), então a gravação termina depois da resposta
  saveClick(code, req, visitor).catch((e) => console.log("[clique] erro:", (e as Error).message));

  const res = new Response(null, { status: 302, headers: { Location: target } });
  if (!cookie) res.headers.append("Set-Cookie", `v=${visitor}; Max-Age=${YEAR}; Path=/r; HttpOnly; Secure; SameSite=Lax`);
  return res;
}
