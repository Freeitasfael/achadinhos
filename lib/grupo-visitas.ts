// Registro das aberturas da página /grupo e dos toques em "Entrar" (sem IP, sem dado pessoal).
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { normalizeOrigem } from "@/lib/origem";
import { deviceOf, isBot } from "@/lib/track";
import { getBridge } from "@/lib/wa-bridge";

const YEAR = 60 * 60 * 24 * 365;

/** Origem e marca anônima do visitante (cookie "v" só das páginas /grupo) */
export function visitOf(req: Request) {
  const origem = normalizeOrigem(new URL(req.url).searchParams.get("origem"));
  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)v=([\w-]{8,40})/)?.[1];
  const visitor = cookie || crypto.randomUUID();
  const setCookie = cookie ? null : `v=${visitor}; Max-Age=${YEAR}; Path=/grupo; HttpOnly; Secure; SameSite=Lax`;
  return { origem, visitor, setCookie };
}

/** Grava sem esperar: chame sem await, depois de montar a resposta (o servidor fica sempre ligado) */
export function saveGrupoEvento(kind: "visita" | "entrar", req: Request, origem: string, visitor: string) {
  const ua = req.headers.get("user-agent");
  const bot = isBot(ua);
  Promise.resolve(db.from("grupo_visitas").insert({ kind, origem, visitor: bot ? null : visitor, device: deviceOf(ua), bot }))
    .then(({ error }) => { if (error) console.log("[grupo] não gravou:", error.message); })
    .catch((e) => console.log("[grupo] erro:", (e as Error).message));
}

/** Endereço público do painel (para a imagem da prévia precisar de URL completa) */
export function baseUrl(req: Request): string {
  const env = process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL;
  if (env) return env.replace(/\/+$/, "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] || new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

type G = typeof globalThis & { __grupoInvite?: { url: string | null; at: number } };

/** Link de convite do grupo principal (o robô é admin); guardado por 6 h */
export async function groupInvite(): Promise<string | null> {
  if (process.env.GROUP_INVITE_URL) return process.env.GROUP_INVITE_URL;
  const g = globalThis as G;
  if (g.__grupoInvite && Date.now() - g.__grupoInvite.at < (g.__grupoInvite.url ? 6 * 3600e3 : 5 * 60e3)) return g.__grupoInvite.url; // sem convite: tenta de novo em 5 min
  let url: string | null = null;
  try {
    const { data: qg } = await db.from("queue_groups").select("groups(external_id), queues!inner(active)").eq("queues.active", true).limit(1);
    const jid = (qg?.[0] as unknown as { groups: { external_id: string } } | undefined)?.groups?.external_id;
    const code = jid ? await getBridge()?.inviteCode?.(jid) : undefined;
    url = code ? `https://chat.whatsapp.com/${code}` : null;
  } catch { url = null; }
  g.__grupoInvite = { url, at: Date.now() };
  return url;
}
