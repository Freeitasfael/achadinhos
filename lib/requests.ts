/**
 * Pedido por resposta (pedido em 11/12/2026): alguém escreve no grupo "procuro air fryer",
 * o robô busca na Shopee e no Mercado Livre (a mesma busca da tela /busca, com o antigolpe)
 * e responde citando a mensagem, com até 2 opções e link de afiliado.
 * Limites contra abuso e ban: 3 pedidos por pessoa por dia, 30 por grupo por dia, respostas só das 8h às 22h.
 */
import { db } from "./db";
import { brl, fold } from "./text";
import { spDay, spHour } from "./achado";

export const PER_PERSON_DAY = 3;
export const PER_GROUP_DAY = 30;
/** Espera as duas lojas até 8 min; depois responde com o que tiver (o ML roda no PC e pode estar desligado) */
const WAIT_ALL_MS = 8 * 60_000;
const GIVE_UP_MS = 20 * 60_000;

const TRIGGER = /^(?:(?:eu\s+)?(?:to|tou|estou|ta|tô)\s+)?(?:procuro|procurando|busca|buscar|acha pra mim|alguem (?:tem|sabe onde (?:tem|acho|compra|comprar))|tem (?:promo|promocao|oferta|desconto) (?:de|do|da|pra|para))\s+(.+)$/;
const FILLER = /^(?:um|uma|uns|umas|o|a|os|as|de|do|da|por|pra|para|algum|alguma|oferta de|promo de)\s+/;

/** "Procuro uma air fryer boa!" → "air fryer boa"; mensagem que não é pedido → null */
export function parseRequest(text: string): string | null {
  const t = fold(text).replace(/\s+/g, " ").trim();
  if (!t || t.length > 120 || /https?:|www\./.test(t)) return null;
  const m = TRIGGER.exec(t);
  if (!m) return null;
  let q = m[1].replace(/[?!.,;:]+/g, " ").replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) q = q.replace(FILLER, "");
  q = q.replace(/\s+(?:por favor|pfv|pf|pls|ai|gente|galera|alguem)$/, "").trim();
  const words = q.split(" ").filter(Boolean);
  if (q.length < 3 || words.length > 8) return null;
  return q;
}

export type Found = { title: string; price: number; listPrice?: number; link: string; store: string; official: boolean; image?: string };

/** Até 2 opções: a de melhor custo-benefício e, se for outra, a mais barata confiável */
export function pickOptions<T extends { price: number; score: number; value?: number; approved: boolean; affiliateUrl?: string }>(results: T[]): T[] {
  const ok = results.filter((r) => r.approved && r.affiliateUrl).sort((a, b) => a.price - b.price);
  if (!ok.length) return [];
  const cheapest = ok[0];
  const best = [...ok].sort((a, b) => (b.value ?? b.score) - (a.value ?? a.score) || a.price - b.price)[0];
  return best === cheapest ? [best] : [best, cheapest];
}

export function answerText(query: string, name: string | null, found: Found[]): string {
  const who = name ? `, ${name.split(" ")[0]}` : "";
  if (!found.length) return `🔎 Procurei *${query}*${who}, mas não achei nenhuma oferta confiável agora 😕\nTenta escrever de outro jeito (ex.: marca e modelo).`;
  const lines = [`🔎 Achei pra você${who}!`];
  found.forEach((f, i) => {
    const off = f.listPrice && f.listPrice > f.price ? Math.round((1 - f.price / f.listPrice) * 100) : 0;
    lines.push("",
      `${found.length > 1 ? (i === 0 ? "⭐ *Melhor custo-benefício:* " : "💰 *Mais barato:* ") : ""}${f.title.slice(0, 90)}`,
      f.listPrice && off ? `De ~${brl(f.listPrice)}~ por *${brl(f.price)}* (-${off}%)` : `Por *${brl(f.price)}*`,
      `🛒 ${f.store}${f.official ? " • Loja oficial ✅" : ""}`,
      `👉 ${f.link}`);
  });
  return lines.join("\n");
}

export async function requestsOn(): Promise<boolean> {
  const { data } = await db.from("settings").select("requests_on, paused").eq("id", 1).single();
  return (data?.requests_on ?? true) && !data?.paused;
}

/** Mensagem nova no grupo: se for pedido, anota e manda buscar nas lojas */
export async function onGroupText(groupId: string, jid: string, name: string | null, msgId: string, text: string) {
  const query = parseRequest(text);
  if (!query || !(await requestsOn())) return;
  const dayStart = new Date(`${spDay(new Date())}T03:00:00Z`).toISOString(); // 0h de São Paulo
  const [{ count: mine }, { count: group }] = await Promise.all([
    db.from("group_requests").select("id", { count: "exact", head: true }).eq("jid", jid).gte("created_at", dayStart).neq("status", "limit"),
    db.from("group_requests").select("id", { count: "exact", head: true }).eq("group_id", groupId).gte("created_at", dayStart).neq("status", "limit"),
  ]);
  const base = { group_id: groupId, jid, name, wa_msg_id: msgId, text: text.slice(0, 300), query };
  // passou do limite: anota (para o painel) mas não busca nem responde
  if ((mine ?? 0) >= PER_PERSON_DAY || (group ?? 0) >= PER_GROUP_DAY) {
    await db.from("group_requests").insert({ ...base, status: "limit" });
    return;
  }
  // mesma busca nas últimas 2 horas: reaproveita (não busca de novo)
  const since = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data: recent } = await db.from("searches").select("id, marketplace").eq("query", query).gte("created_at", since)
    .in("status", ["pending", "running", "done"]).order("created_at", { ascending: false });
  const ids: string[] = [];
  for (const mk of ["shopee", "mercadolivre", ...(process.env.AMAZON_TAG?.trim() ? ["amazon" as const] : [])]) {
    const hit = recent?.find((r) => r.marketplace === mk);
    if (hit) { ids.push(hit.id); continue; }
    const { data } = await db.from("searches").insert({ query, marketplace: mk }).select("id").single();
    if (data) ids.push(data.id);
  }
  await db.from("group_requests").insert({ ...base, search_ids: ids });
}

type Req = { id: string; group_id: string; jid: string; name: string | null; wa_msg_id: string; text: string; query: string; search_ids: string[]; created_at: string };
type Search = { id: string; marketplace: string; status: string; results: (Found & { url: string; affiliateUrl?: string; seller?: string; score: number; approved: boolean })[] | null };
export type Replier = (groupJid: string, text: string, quote: { id: string; participant: string; text: string }, imageUrl?: string) => Promise<unknown>;

const STORE: Record<string, string> = { shopee: "Shopee", mercadolivre: "Mercado Livre", amazon: "Amazon" };

/** Responde os pedidos que já têm resultado (roda a cada minuto; no máximo 3 por vez, com espaço entre eles) */
export async function answerRequests(reply: Replier, makeLink: (target: string, title: string, groupId: string) => Promise<string>, now = new Date()) {
  if (spHour(now) < 8 || spHour(now) >= 22 || !(await requestsOn())) return 0;
  const { data: reqs } = await db.from("group_requests").select("*").eq("status", "pending").order("created_at").limit(3);
  let n = 0;
  for (const r of (reqs || []) as Req[]) {
    const age = now.getTime() - Date.parse(r.created_at);
    const { data: ss } = await db.from("searches").select("id, marketplace, status, results").in("id", r.search_ids);
    const searches = (ss || []) as Search[];
    const finished = searches.filter((s) => s.status === "done" || s.status === "error");
    const ready = finished.length === searches.length || (age > WAIT_ALL_MS && finished.some((s) => s.results?.some((x) => x.approved))) || age > GIVE_UP_MS;
    if (!ready) continue;
    // reserva o pedido: só uma cópia do robô responde
    const { data: claimed } = await db.from("group_requests").update({ status: "answered", answered_at: now.toISOString() })
      .eq("id", r.id).eq("status", "pending").select("id");
    if (!claimed?.length) continue;
    try {
      const all = searches.flatMap((s) => (s.results || []).map((x) => ({ ...x, store: STORE[s.marketplace] ?? s.marketplace })));
      const picks = pickOptions(all);
      const found: Found[] = [];
      for (const p of picks) found.push({ title: p.title, price: p.price, listPrice: p.listPrice, store: p.store, official: !!p.official,
        image: p.image, link: await makeLink(p.affiliateUrl!, p.title, r.group_id) });
      const text = answerText(r.query, r.name, found);
      const { data: g } = await db.from("groups").select("external_id").eq("id", r.group_id).single();
      if (!g) throw new Error("grupo não encontrado");
      await reply(g.external_id, text, { id: r.wa_msg_id, participant: r.jid, text: r.text }, found[0]?.image);
      await db.from("group_requests").update({ status: found.length ? "answered" : "nothing", answer: text }).eq("id", r.id);
      n++;
      await new Promise((res) => setTimeout(res, 15_000 + Math.random() * 15_000)); // espaço entre respostas
    } catch (e) {
      await db.from("group_requests").update({ status: "error", error: (e as Error).message }).eq("id", r.id);
    }
  }
  return n;
}
