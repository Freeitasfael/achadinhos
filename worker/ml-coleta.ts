/**
 * Coleta do Mercado Livre no PC (IP do Brasil): roda UMA vez e sai.
 * O Agendador de Tarefas do Windows chama a cada 30 min (scripts/agendar-ml.ps1).
 * Só coleta e põe na fila; quem envia é o Render (não liga WhatsApp aqui, para não derrubar a sessão de lá).
 */
import fs from "node:fs";
import { enqueue } from "../lib/pipeline";
import { getSettings } from "../lib/settings";
import { mlEnabled } from "./collectors/mercadolivre";
import { collectMl, log } from "./collect";

const PAUSE_FILE = "./ml-pausa.txt"; // captcha/login: guarda até quando ficar parado
const PAUSE_MS = 6 * 60 * 60 * 1000;

async function main() {
  if (!mlEnabled()) { log("sem sessão do ML (rode npm run ml:login)"); return; }
  const until = fs.existsSync(PAUSE_FILE) ? Number(fs.readFileSync(PAUSE_FILE, "utf8")) : 0;
  if (Date.now() < until) { log(`ML em pausa até ${new Date(until).toLocaleString("pt-BR")} (pediu captcha/login)`); return; }

  const cfg = await getSettings();
  if (cfg.paused) { log("operação pausada no painel"); return; }

  const { approved, captcha } = await collectMl(cfg);
  if (captcha) fs.writeFileSync(PAUSE_FILE, String(Date.now() + PAUSE_MS));
  else if (fs.existsSync(PAUSE_FILE)) fs.unlinkSync(PAUSE_FILE);

  await enqueue(approved);
  log(`coleta ML (PC): ${approved.length} ofertas aprovadas`);
}

main().catch((e) => log("erro na coleta do ML", e)).finally(() => process.exit(0));
