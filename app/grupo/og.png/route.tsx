/** Imagem da prévia do link /grupo (WhatsApp, Instagram): 1200x630, gerada uma vez e guardada na memória */
import { ImageResponse } from "next/og";

type G = typeof globalThis & { __grupoOg?: ArrayBuffer };

function render() {
  const lojas = ["Amazon", "Mercado Livre", "Shopee"];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 90px", background: "linear-gradient(135deg, #15803d 0%, #16a34a 55%, #22c55e 100%)", color: "#fff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, letterSpacing: 6, opacity: 0.9 }}>GRUPO DE WHATSAPP</div>
        <div style={{ display: "flex", fontSize: 150, fontWeight: 800, lineHeight: 1, marginTop: 10 }}>PLIM</div>
        <div style={{ display: "flex", fontSize: 58, fontWeight: 700, marginTop: 8 }}>Ofertas e cupons todo dia</div>
        <div style={{ display: "flex", gap: 16, marginTop: 40 }}>
          {lojas.map((l) => (
            <div key={l} style={{ display: "flex", background: "#fff", color: "#15803d", fontSize: 32, fontWeight: 700, padding: "12px 26px", borderRadius: 999 }}>{l}</div>
          ))}
        </div>
        <div style={{ display: "flex", fontSize: 30, marginTop: 36, opacity: 0.95 }}>Preço conferido contra falso desconto · Entrada grátis</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}

export async function GET() {
  const g = globalThis as G;
  g.__grupoOg ??= await render().arrayBuffer();
  return new Response(g.__grupoOg, {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=86400, stale-while-revalidate=604800" },
  });
}
