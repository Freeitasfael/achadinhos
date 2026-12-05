/** Health check do Render (público, sem dados) */
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ ok: true });
}
