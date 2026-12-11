/**
 * Buscas do Mercado Livre pedidas na tela /busca, processadas no PC (IP do Brasil).
 * O Agendador do Windows chama a cada 2 min (scripts/agendar-ml.ps1); sem pedido pendente, sai na hora sem abrir o ML.
 */
import { applyKeysToEnv } from "../lib/keys";
import fs from "node:fs";
import { mlEnabled } from "./collectors/mercadolivre";
import { log } from "./collect";
import { processSearches } from "./search";
import { radarCopyMl } from "./radar";

const PAUSE_FILE = "./ml-pausa.txt"; // o mesmo da coleta: captcha/login pausa as duas coisas
const PAUSE_MS = 6 * 60 * 60 * 1000;

async function main() {
  await applyKeysToEnv().catch(() => {}); // etiqueta do ML salva no painel
  if (!mlEnabled()) return;
  const until = fs.existsSync(PAUSE_FILE) ? Number(fs.readFileSync(PAUSE_FILE, "utf8")) : 0;
  if (Date.now() < until) return;
  await processSearches("mercadolivre", 3, (e) => {
    log("busca ML: captcha/login, robô pausado por 6 h", e.message);
    fs.writeFileSync(PAUSE_FILE, String(Date.now() + PAUSE_MS));
  });
  // radar de concorrentes: posts do ML marcados para copiar (sem pendência, não abre o ML)
  const n = await radarCopyMl();
  if (n) log(`radar: ${n} post(s) do ML copiado(s) para a fila`);
}

main().catch((e) => log("erro nas buscas do ML", e)).finally(() => process.exit(0));
