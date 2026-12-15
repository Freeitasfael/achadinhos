/**
 * Buscas do Mercado Livre pedidas na tela /busca, processadas no PC (IP do Brasil).
 * Também as buscas da Amazon. O Agendador do Windows chama a cada 2 min (scripts/agendar-ml.ps1); sem pedido pendente, sai na hora sem abrir o ML.
 */
import { applyKeysToEnv } from "../lib/keys";
import fs from "node:fs";
import { CaptchaError, mlAffiliateLinks, mlEnabled } from "./collectors/mercadolivre";
import { db } from "../lib/db";
import { amazonEnabled } from "./collectors/amazon";
import { log } from "./collect";
import { processSearches } from "./search";
import { radarCopyMl } from "./radar";

const PAUSE_FILE = "./ml-pausa.txt"; // o mesmo da coleta: captcha/login pausa as duas coisas
const PAUSE_MS = 6 * 60 * 60 * 1000;

const AMAZON_PAUSE = "./amazon-pausa.txt";

/** Buscas da Amazon também rodam aqui no PC (mais memória e internet de casa: menos captcha) */
async function amazonSearches() {
  if (!amazonEnabled()) return;
  const until = fs.existsSync(AMAZON_PAUSE) ? Number(fs.readFileSync(AMAZON_PAUSE, "utf8")) : 0;
  if (Date.now() < until) return;
  await processSearches("amazon", 2, (e) => {
    log("busca Amazon: captcha, pausada por 3 h", e.message);
    fs.writeFileSync(AMAZON_PAUSE, String(Date.now() + 3 * 3600_000));
  });
}

/** Conversor de link: até 10 links do ML de uma vez no gerador de links (sem pendência, não abre o ML) */
async function convertMlLinks(): Promise<number> {
  const { data } = await db.from("link_conversions").select("id, target").eq("store", "mercadolivre").eq("status", "pending")
    .not("target", "is", null).order("created_at").limit(10);
  if (!data?.length) return 0;
  const links = await mlAffiliateLinks([...new Set(data.map((r) => r.target as string))]);
  const now = new Date().toISOString();
  for (const r of data) {
    const link = links[r.target as string];
    await db.from("link_conversions").update(link ? { status: "done", result: link, processed_at: now }
      : { status: "error", error: "o gerador do ML não devolveu o link deste produto", processed_at: now }).eq("id", r.id);
  }
  return data.length;
}

async function main() {
  await applyKeysToEnv().catch(() => {}); // etiqueta do ML e ID da Amazon salvos no painel
  await amazonSearches().catch((e) => log("erro nas buscas da Amazon", e));
  if (!mlEnabled()) return;
  const until = fs.existsSync(PAUSE_FILE) ? Number(fs.readFileSync(PAUSE_FILE, "utf8")) : 0;
  if (Date.now() < until) return;
  await processSearches("mercadolivre", 3, (e) => {
    log("busca ML: captcha/login, robô pausado por 6 h", e.message);
    fs.writeFileSync(PAUSE_FILE, String(Date.now() + PAUSE_MS));
  });
  // conversor de link (tela /conversor): links do ML colados no painel viram o seu link
  const conv = await convertMlLinks().catch((e) => {
    if (e instanceof CaptchaError) fs.writeFileSync(PAUSE_FILE, String(Date.now() + PAUSE_MS));
    log("conversor de link do ML", e); return 0;
  });
  if (conv) log(`conversor: ${conv} link(s) do ML convertido(s)`);
  // radar de concorrentes: posts do ML marcados para copiar (sem pendência, não abre o ML)
  const n = await radarCopyMl();
  if (n) log(`radar: ${n} post(s) do ML copiado(s) para a fila`);
}

main().catch((e) => log("erro nas buscas do ML", e)).finally(() => process.exit(0));
