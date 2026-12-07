import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
export default {
  images: { unoptimized: true },
  outputFileTracingRoot: root, // evita o Next pegar um package-lock.json de uma pasta acima
  serverExternalPackages: ["playwright", "baileys", "pino"],
};
