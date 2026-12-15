/**
 * Buscas do Mercado Livre pedidas na tela /busca, processadas no PC (IP do Brasil).
 * Também as buscas da Amazon. O Agendador do Windows chama a cada 2 min (scripts/agendar-ml.ps1); sem pedido pendente, sai na hora sem abrir o ML.
 */
import { applyKeysToEnv } from "../lib/keys";
import fs from "node:fs";
import { CaptchaError, mlAffiliateLinks, mlEnabled } from "./collectors/mercadolivre";
import { db } from "../lib/db";
import { AmazonBlockedError, amazonDeals, amazonEnabled, parseAsin } from "./collectors/amazon";
import { dealsWindow, pickDeals } from "../lib/amazon-deals";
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

const DEALS_LAST = "./logs/amazon-ofertas.txt"; // última janela lida (ex.: 2026-12-15@9)
const DAY = 24 * 3600_000;

/** Links colados/automáticos desde `since`, de 1000 em 1000 (o Supabase devolve no máximo 1000 por vez) */
async function linksSince(since: string): Promise<string[]> {
  const out: string[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db.from("manual_links").select("url").gte("created_at", since)
      .order("created_at").range(from, from + 999);
    if (error) throw new Error(`banco: ${error.message}`);
    out.push(...(data ?? []).map((l) => String(l.url)));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/**
 * ASINs que não devem voltar (7 dias): links pendentes/processados, ofertas na fila ou enviadas
 * e ofertas recusadas pelo antigolpe (rejected/blocked), para não gastar leitura com o mesmo produto ruim.
 */
async function recentAsins(asins: string[]): Promise<Set<string>> {
  const since = new Date(Date.now() - 7 * DAY).toISOString();
  const [links, prods] = await Promise.all([
    linksSince(since),
    db.from("products").select("external_id, offers(status, created_at)").eq("marketplace", "amazon").in("external_id", asins),
  ]);
  if (prods.error) throw new Error(`banco: ${prods.error.message}`);
  const out = new Set<string>();
  for (const url of links) { const a = parseAsin(url + "/"); if (a) out.add(a); }
  for (const p of prods.data ?? []) {
    const offers = (p.offers ?? []) as { status: string; created_at: string }[];
    if (offers.some((o) => ["queued", "sent", "rejected", "blocked"].includes(o.status) && o.created_at >= since)) out.add(p.external_id as string);
  }
  return out;
}

/**
 * Ofertas do dia da Amazon: 3 leituras por dia (9h, 14h e 19h de São Paulo), 1 por janela,
 * no máximo 8 produtos novos por leitura (ritmo aprovado pelo Rafael). O Render processa 1 a cada 2 min.
 */
async function amazonDailyDeals() {
  if (!amazonEnabled()) return;
  const win = dealsWindow();
  if (!win) return;
  const last = fs.existsSync(DEALS_LAST) ? fs.readFileSync(DEALS_LAST, "utf8").trim() : "";
  if (last === win) return;
  const until = fs.existsSync(AMAZON_PAUSE) ? Number(fs.readFileSync(AMAZON_PAUSE, "utf8")) : 0;
  if (Date.now() < until) return;
  // marca antes de ler: se falhar, não tenta de novo nesta janela
  fs.mkdirSync("./logs", { recursive: true });
  fs.writeFileSync(DEALS_LAST, win);
  try {
    const deals = await amazonDeals();
    const picks = pickDeals(deals, await recentAsins(deals.map((d) => d.asin)));
    if (picks.length) {
      const { error } = await db.from("manual_links").insert(picks.map((d) => ({ url: `https://www.amazon.com.br/dp/${d.asin}`, source: "auto", prime: d.prime, deal_price: d.price ?? null, deal_list_price: d.listPrice ?? null })));
      if (error) throw new Error(`banco: ${error.message}`);
    }
    log(`ofertas do dia Amazon (${win}): ${deals.length} lidas, ${picks.length} mandadas para o Render`
      + (picks.length ? ` — ${picks.map((d) => `${d.pctOff}%${d.prime ? " Prime" : ""} ${d.title.slice(0, 40)}`).join("; ")}` : ""));
  } catch (e) {
    if (e instanceof AmazonBlockedError) {
      log("ofertas do dia Amazon: captcha, Amazon pausada por 3 h", e.message);
      fs.writeFileSync(AMAZON_PAUSE, String(Date.now() + 3 * 3600_000));
    } else log(`erro nas ofertas do dia da Amazon (${win}); próxima tentativa só na próxima janela`, e);
  }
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
  await amazonDailyDeals().catch((e) => log("erro nas ofertas do dia da Amazon", e));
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
