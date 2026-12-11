import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
export default {
  images: { unoptimized: true },
  outputFileTracingRoot: root, // evita o Next pegar um package-lock.json de uma pasta acima
  serverExternalPackages: ["playwright", "baileys", "pino"],
  experimental: { serverActions: { bodySizeLimit: "6mb" } }, // envio de imagem da campanha pelo painel
  poweredByHeader: false, // não anuncia "Next.js" para quem visita
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },                       // painel não abre dentro de outro site (clique enganado)
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, // não vaza o endereço completo do painel
        { key: "Strict-Transport-Security", value: "max-age=31536000" },   // sempre https
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};
