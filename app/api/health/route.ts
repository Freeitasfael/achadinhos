import { getBridge } from "@/lib/wa-bridge";

/** Health check e "ping" para manter o Render free acordado (público, sem dados sensíveis) */
export const dynamic = "force-dynamic";
export function GET() {
  const st = getBridge()?.status();
  // só ligado/desligado de cada recurso (nunca as chaves)
  return Response.json({
    ok: true, whatsapp: process.env.EVOLUTION_URL ? "evolution" : st?.state ?? "off",
    textoIA: process.env.COPY_AI === "on" && !!process.env.ANTHROPIC_API_KEY,
    fotoIA: process.env.AI_IMAGES === "on" && !!process.env.OPENAI_API_KEY,
    cidades: !!process.env.IPGEO_KEY,
  });
}
