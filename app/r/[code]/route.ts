import { db } from "@/lib/db";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { data } = await db.from("short_links").select("target_url").eq("code", code).single();
  if (!data) return new Response("Link não encontrado", { status: 404 });
  await db.from("clicks").insert({ code, user_agent: req.headers.get("user-agent") });
  return Response.redirect(data.target_url, 302);
}
