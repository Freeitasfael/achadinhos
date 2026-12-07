import { getBridge } from "@/lib/wa-bridge";

/** Health check e "ping" para manter o Render free acordado (público, sem dados sensíveis) */
export const dynamic = "force-dynamic";
export function GET() {
  const st = getBridge()?.status();
  return Response.json({ ok: true, whatsapp: process.env.EVOLUTION_URL ? "evolution" : st?.state ?? "off" });
}
