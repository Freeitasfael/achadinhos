/**
 * Coleta do Mercado Livre no PC (IP do Brasil): roda UMA vez e sai.
 * O Agendador de Tarefas do Windows chama a cada 30 min (scripts/agendar-ml.ps1).
 * Só coleta e põe na fila; quem envia é o Render (não liga WhatsApp aqui, para não derrubar a sessão de lá).
 */
import { applyKeysToEnv } from "../lib/keys";
import fs from "node:fs";
import { enqueue } from "../lib/pipeline";
import { getSettings } from "../lib/settings";
import { mlAffiliateLinks, mlCouponCards, mlEnabled } from "./collectors/mercadolivre";
import { db } from "../lib/db";
import { parseMlCoupon, saveAutoCoupons, type MlCoupon } from "../lib/coupons-auto";
import { collectMl, log } from "./collect";

const PAUSE_FILE = "./ml-pausa.txt"; // captcha/login: guarda até quando ficar parado
const PAUSE_MS = 6 * 60 * 60 * 1000;

async function main() {
  await applyKeysToEnv().catch(() => {}); // etiqueta do ML salva no painel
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
  if (!captcha) await mlCoupons().catch((e) => log("cupons do ML", e));
}

/** Cupons do ML: no máximo a cada 6 h (1 acesso à página de cupons; o link de afiliado dela é gerado 1 vez) */
async function mlCoupons() {
  const { data: st } = await db.from("settings").select("ml_coupons_at, ml_coupons_link").eq("id", 1).single();
  if (st?.ml_coupons_at && Date.now() - new Date(st.ml_coupons_at).getTime() < 6 * 3600_000) return;
  await db.from("settings").update({ ml_coupons_at: new Date().toISOString() }).eq("id", 1);
  const list = (await mlCouponCards()).map((l) => parseMlCoupon(l)).filter((c): c is MlCoupon => !!c);
  const n = await saveAutoCoupons("mercadolivre", list.map((c) => ({ ...c, description: c.scope || null })));
  if (!st?.ml_coupons_link) {
    const page = "https://www.mercadolivre.com.br/cupons";
    // o gerador só aceita página de produto; se não der, usa a página normal e não tenta de novo
    const link = (await mlAffiliateLinks([page]).catch(() => ({} as Record<string, string>)))[page];
    await db.from("settings").update({ ml_coupons_link: link || page }).eq("id", 1);
  }
  log(`cupons do ML: ${n} lidos`);
}

main().catch((e) => log("erro na coleta do ML", e)).finally(() => process.exit(0));
