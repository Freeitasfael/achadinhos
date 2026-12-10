import crypto from "node:crypto";
import { db } from "@/lib/db";
import { clientIp, deviceOf, isBot } from "@/lib/track";

const YEAR = 60 * 60 * 24 * 365;

/** Link curto: registra o clique (grupo, aparelho, visitante anônimo, IP até virar cidade) e redireciona */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { data } = await db.from("short_links").select("target_url").eq("code", code).single();
  if (!data) return new Response("Link não encontrado", { status: 404 });

  const ua = req.headers.get("user-agent");
  const g = Number(new URL(req.url).searchParams.get("g")) || null;
  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)v=([\w-]{8,40})/)?.[1];
  const visitor = cookie || crypto.randomUUID();
  const bot = isBot(ua);
  try {
    const group = g ? (await db.from("groups").select("id").eq("num", g).maybeSingle()).data : null;
    await db.from("clicks").insert({
      code, user_agent: ua, group_id: group?.id ?? null, visitor, device: deviceOf(ua), bot,
      ip: bot ? null : clientIp(req.headers), geo_status: bot ? "skip" : "pending",
    });
  } catch { /* o clique nunca pode travar o redirecionamento */ }

  const res = new Response(null, { status: 302, headers: { Location: data.target_url } });
  if (!cookie) res.headers.append("Set-Cookie", `v=${visitor}; Max-Age=${YEAR}; Path=/r; HttpOnly; Secure; SameSite=Lax`);
  return res;
}
