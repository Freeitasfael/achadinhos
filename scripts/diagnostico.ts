/**
 * Por que não está saindo nada no grupo? Só LÊ o banco (não envia, não muda nada).
 *   npm run diagnostico
 * Usa o mesmo .env do PC (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY).
 */
import { db } from "../lib/db";

const ok = (m: string) => console.log("  ✔", m);
const bad = (m: string) => console.log("  ✖", m);
const info = (m: string) => console.log("   ", m);
const sp = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nunca");

/** Colunas que o robô usa no envio e na coleta, por migration (falta de uma quebra o envio sem aviso) */
const COLUMNS: [string, string, string][] = [
  ["0009_imagens_ia", "offers", "ai_image_url"],
  ["0010_metricas", "sends", "wa_msg_id"],
  ["0012_comissao", "offers", "commission_rate"],
  ["0013_achado_do_dia", "sends", "highlight"],
  ["0016_fila_manual", "queue_items", "pin"],
  ["0021_filtro_ofertas", "offers", "free_shipping"],
  ["0022_cupom_produto", "offers", "coupon_text"],
];

async function main() {
  console.log("\n1. Banco (migrations)");
  for (const [mig, table, col] of COLUMNS) {
    const { error } = await db.from(table).select(col).limit(1);
    if (error) bad(`${mig}: falta ${table}.${col} → rode supabase/migrations/${mig}.sql no SQL Editor do Supabase (${error.message})`);
    else ok(`${mig}`);
  }

  console.log("\n2. Pausa");
  const { data: st } = await db.from("settings").select("paused").eq("id", 1).single();
  if (st?.paused) bad("Envios PAUSADOS no painel (botão Retomar envios no Início)"); else ok("não está pausado");

  console.log("\n3. Filas e grupos");
  const now = new Date();
  const hhmm = now.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour12: false }).slice(0, 5);
  const { data: queues, error: qErr } = await db.from("queues").select("*, queue_groups(groups(name, channel, active))");
  if (qErr) bad(`erro ao ler filas: ${qErr.message}`);
  if (!queues?.length) bad("nenhuma fila criada (Grupos e filas no painel)");
  for (const q of queues || []) {
    const groups = (q.queue_groups || []).map((qg: { groups: { name: string; channel: string; active: boolean } | null }) => qg.groups).filter(Boolean);
    const activeGroups = groups.filter((g: { active: boolean }) => g.active);
    const { count } = await db.from("queue_items").select("id", { count: "exact", head: true }).eq("queue_id", q.id);
    console.log(`  Fila "${q.name}"`);
    q.active ? ok("fila ligada") : bad("fila DESLIGADA");
    activeGroups.length ? ok(`${activeGroups.length} grupo(s) ativo(s): ${activeGroups.map((g: { name: string }) => g.name).join(", ")}`) : bad("nenhum grupo ativo nesta fila");
    const from = String(q.active_from).slice(0, 5), to = String(q.active_to).slice(0, 5);
    hhmm >= from && hhmm <= to ? ok(`dentro do horário (${from}–${to})`) : info(`fora do horário agora (${from}–${to}); volta a enviar às ${from}`);
    count ? ok(`${count} produto(s) esperando`) : bad("fila VAZIA: a coleta não está pondo produtos (veja o item 5)");
    info(`próximo envio liberado: ${sp(q.next_send_at)} · último: ${sp(q.last_sent_at)}`);
  }

  console.log("\n4. Últimos envios");
  const { data: last } = await db.from("sends").select("status, error, sent_at, groups(name)").order("sent_at", { ascending: false }).limit(8);
  if (!last?.length) bad("nenhum envio registrado");
  for (const s of last || []) {
    const g = (s as unknown as { groups: { name: string } | null }).groups?.name ?? "?";
    s.status === "ok" ? info(`${sp(s.sent_at)} ✔ ${g}`) : info(`${sp(s.sent_at)} ✖ ${g}: ${s.error}`);
  }

  console.log("\n5. Coleta (últimas 24 h)");
  const since = new Date(Date.now() - 864e5).toISOString();
  const { data: offers } = await db.from("offers").select("status, created_at, products(marketplace)").gte("created_at", since);
  const by = new Map<string, number>();
  for (const o of offers || []) {
    const m = (o as unknown as { products: { marketplace: string } | null }).products?.marketplace ?? "?";
    by.set(`${m}/${o.status}`, (by.get(`${m}/${o.status}`) ?? 0) + 1);
  }
  if (!by.size) bad("nenhuma oferta avaliada em 24 h: nem Shopee (Render) nem ML (PC) estão coletando");
  for (const [k, n] of [...by].sort()) info(`${k}: ${n}`);
  const lastOf = async (m: string) => (await db.from("products").select("updated_at:created_at").eq("marketplace", m)
    .order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
  for (const m of ["shopee", "mercadolivre"]) info(`último produto novo de ${m}: ${sp((await lastOf(m))?.updated_at)}`);

  console.log("\n6. Avisos do painel (não lidos)");
  const { data: alerts } = await db.from("alerts").select("level, message, created_at").eq("seen", false).order("created_at", { ascending: false }).limit(10);
  if (!alerts?.length) ok("nenhum");
  for (const a of alerts || []) info(`${sp(a.created_at)} [${a.level}] ${a.message}`);
  console.log("\nWhatsApp: veja a tela WhatsApp do painel (precisa estar Conectado) e /api/health (campo whatsapp = open).\n");
}

main().catch((e) => { console.error("erro:", (e as Error).message); process.exitCode = 1; });
