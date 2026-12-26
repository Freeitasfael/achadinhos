/**
 * Campanhas da semana com IA (pedido em 11/12/2026): o usuário escreve o que quer para os próximos dias,
 * a IA monta o texto de cada horário e a descrição da imagem; o robô gera as imagens.
 * Tudo nasce como RASCUNHO: só sai para o grupo depois de aprovado na tela Campanhas.
 */
import { db } from "./db";
import { aiImagesOn, postPhoto } from "./aiimage";
import { aiImage, aiText, extractJson } from "./ai";
import { bigDates } from "./dates";
import { activeThemes } from "./season";
import { rankedQueue } from "./ranking";
import { currentPoll } from "./poll";
import { spDay, spHour } from "./achado";
import { spWeekday } from "./poll";

export const DEFAULT_PROMPT = "Uma campanha por dia para animar o grupo: datas especiais da semana, dicas de economia, chamada para os achados do dia e para a enquete. Tom leve e próximo.";

export type Slot = { date: string; time: string; iso: string };

/** Horários de cada dia do período (horário de Brasília) */
export function slotsFor(startDate: string, days: number, times: string[]): Slot[] {
  const out: Slot[] = [];
  const start = new Date(`${startDate}T12:00:00Z`);
  for (let d = 0; d < days; d++) {
    const date = new Date(start.getTime() + d * 864e5).toISOString().slice(0, 10);
    for (const time of [...times].sort()) out.push({ date, time, iso: new Date(`${date}T${time}:00-03:00`).toISOString() });
  }
  return out;
}

/** "12:00, 19h,20:30" → ["12:00","19:00","20:30"] (só horários válidos, sem repetir, até 3) */
export function parseTimes(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(\d{1,2})(?:[:h](\d{2}))?/g)) {
    const h = Number(m[1]), mi = Number(m[2] ?? 0);
    if (h <= 23 && mi <= 59) out.add(`${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`);
  }
  return [...out].sort().slice(0, 3);
}

const WEEKDAY = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export type PlannedItem = { slot: number; title: string; body: string; image_text?: string; image_prompt?: string; product?: number | null };

export function planPrompt(userPrompt: string, slots: Slot[], ctx: { dates: string[]; themes: string[]; poll?: string; products: { title: string; price: number }[] }): string {
  const list = slots.map((s, i) => {
    const d = new Date(`${s.date}T12:00:00Z`);
    return `${i}: ${WEEKDAY[d.getUTCDay()]} ${s.date.slice(8, 10)}/${s.date.slice(5, 7)} às ${s.time}`;
  }).join("\n");
  return `Você cria as campanhas (mensagens que não são uma oferta comum) de um grupo de ofertas no WhatsApp, no Brasil.
O dono do grupo pediu para estes dias:
"""${userPrompt.slice(0, 1500)}"""

Horários (uma mensagem para CADA um):
${list}

Contexto que pode usar:
- Datas especiais perto do período: ${ctx.dates.join("; ") || "nenhuma"}
- Temas da estação: ${ctx.themes.join(", ") || "nenhum"}
${ctx.poll ? `- O grupo votou na enquete e quer mais: ${ctx.poll}\n` : ""}- Produtos bons que estão na fila (pode destacar UM por mensagem, pelo número, quando combinar):
${ctx.products.map((p, i) => `  ${i}. ${p.title.slice(0, 80)} — R$ ${p.price.toFixed(2)}`).join("\n")}

Regras do texto (campo "body"):
- português do Brasil, tom leve e próximo, como uma pessoa falando; 2 a 6 linhas curtas; até 3 emojis; pode usar *negrito* do WhatsApp;
- não invente preço, cupom, desconto, prazo ou estoque; não prometa o que não existe; sem "imperdível", "corre" ou exagero;
- não coloque link (se destacar um produto, o link é colocado depois automaticamente);
- mensagens diferentes entre si (não repita a mesma ideia em dias seguidos).

Responda SÓ com um JSON (lista), um item por horário:
[{"slot": 0, "title": "nome interno curto", "body": "texto da mensagem", "image_text": "até 4 palavras para escrever na imagem", "image_prompt": "descrição em inglês da imagem (cena, cores, clima), sem marcas reais e sem preços", "product": número do produto ou null}]`;
}

/** Link do post já pronto (o /r/… que vai no texto da oferta) */
export const linkFromPost = (postText?: string | null) => postText?.match(/https?:\/\/\S+\/r\/[\w-]+/)?.[0];

/** Gera os rascunhos de um planejamento (roda no robô; pode levar 1 a 2 min) */
export async function runPlan(planId: string) {
  const { data: plan } = await db.from("campaign_plans").select("*").eq("id", planId).single();
  if (!plan) return;
  try {
    const slots = slotsFor(plan.start_date, plan.days, plan.times);
    const y = Number(plan.start_date.slice(0, 4));
    const from = new Date(`${plan.start_date}T12:00:00Z`).getTime() - 3 * 864e5, to = from + (plan.days + 10) * 864e5;
    const dates = [...bigDates(y), ...bigDates(y + 1).map((d) => ({ ...d, y: y + 1 }))]
      .map((d) => ({ name: d.name, t: new Date(`${("y" in d ? d.y : y)}-${d.md}T12:00:00Z`).getTime() }))
      .filter((d) => d.t >= from && d.t <= to).map((d) => `${d.name} (${new Date(d.t).toISOString().slice(8, 10)}/${new Date(d.t).toISOString().slice(5, 7)})`);
    const top = (await rankedQueue()).slice(0, 12);
    const { data: offers } = await db.from("queue_items").select("id, offers(id, price, post_text, ai_image_url, products(title, image_url))").in("id", top.map((t) => t.id));
    const products = top.map((t) => (offers as unknown as { id: string; offers: { id: string; price: number; post_text: string | null; ai_image_url: string | null; products: { title: string; image_url: string | null } } }[] | null)?.find((o) => o.id === t.id)?.offers).filter(Boolean) as { id: string; price: number; post_text: string | null; ai_image_url: string | null; products: { title: string; image_url: string | null } }[];
    const poll = await currentPoll().catch(() => null);
    const prompt = planPrompt(plan.prompt, slots, {
      dates, themes: activeThemes(new Date(`${plan.start_date}T12:00:00Z`)).map((t) => t.name),
      poll: poll?.tally[0]?.votes ? poll.tally[0].label : undefined,
      products: products.map((p) => ({ title: p.products.title, price: Number(p.price) })),
    });
    const items = extractJson<PlannedItem[]>(await aiText(prompt, 8000));
    const rows = [];
    for (const it of items) {
      const s = slots[it.slot];
      if (!s || !it.body?.trim()) continue;
      const prod = it.product != null ? products[it.product] : undefined;
      const link = linkFromPost(prod?.post_text);
      const body = `${it.body.trim()}${link ? `\n\n👉 ${link}` : ""}`.slice(0, 1000);
      rows.push({
        title: (it.title || "Campanha").slice(0, 80), body, send_at: s.iso, status: "draft", plan_id: plan.id,
        image_prompt: it.image_prompt?.slice(0, 600) ?? null, image_text: it.image_text?.slice(0, 40) ?? null,
        // com produto: usa a foto dele (já pronta) em vez de gerar outra
        image_url: prod ? postPhoto(prod.ai_image_url, prod.products.image_url) : null,
        image_status: prod ? "ok" : plan.with_images && aiImagesOn() && it.image_prompt ? "pending" : null,
      });
    }
    if (!rows.length) throw new Error("a IA não devolveu nenhuma mensagem");
    await db.from("campaigns").insert(rows);
    await db.from("campaign_plans").update({ status: "done", error: null }).eq("id", plan.id);
  } catch (e) {
    await db.from("campaign_plans").update({ status: "error", error: (e as Error).message.slice(0, 300) }).eq("id", plan.id);
  }
}

/** Pega o próximo planejamento pendente (só uma cópia do robô roda cada um) */
export async function runPendingPlans() {
  const { data } = await db.from("campaign_plans").select("id").eq("status", "pending").order("created_at").limit(1);
  for (const p of data || []) {
    const { data: claimed } = await db.from("campaign_plans").update({ status: "running" }).eq("id", p.id).eq("status", "pending").select("id");
    if (claimed?.length) await runPlan(p.id);
  }
}

export function imagePrompt(c: { image_prompt: string | null; image_text: string | null; title: string }) {
  return `Square promotional image for a Brazilian WhatsApp deals group. ${c.image_prompt || c.title}.
${c.image_text ? `Write ONLY this short headline, in big, bold, perfectly spelled Brazilian Portuguese letters: "${c.image_text}". No other words anywhere in the image.` : "No text or words anywhere in the image."}
Modern, vibrant, clean composition with good contrast, flat-lay or illustrated style.
No logos or icons of any app or brand (no WhatsApp, Shopee, Mercado Livre or Amazon logos), no buttons, no prices other than in the headline, no people's faces.`;
}

/** Gera as imagens que faltam (até 2 por vez) e guarda na pasta pública "posts/campanhas" */
export async function makeCampaignImages() {
  const { data } = await db.from("campaigns").select("id, title, image_prompt, image_text").eq("image_status", "pending").order("send_at").limit(2);
  for (const c of data || []) {
    try {
      const img = await aiImage(imagePrompt(c));
      const path = `campanhas/${c.id}-${Date.now()}.${img.type.includes("png") ? "png" : "jpg"}`;
      const up = await db.storage.from("posts").upload(path, img.bytes, { contentType: img.type, upsert: true });
      if (up.error) throw new Error(up.error.message);
      await db.from("campaigns").update({ image_url: db.storage.from("posts").getPublicUrl(path).data.publicUrl, image_status: "ok", error: null }).eq("id", c.id);
    } catch (e) {
      await db.from("campaigns").update({ image_status: "error", error: `imagem: ${(e as Error).message.slice(0, 200)}` }).eq("id", c.id);
    }
  }
}

/** Planejamento automático: domingo a partir das 18h cria os rascunhos da semana seguinte (se ligado) */
export async function autoWeeklyPlan(now = new Date()) {
  if (spWeekday(now) !== 0 || spHour(now) < 18) return false;
  const { data: st } = await db.from("settings").select("campaign_auto, campaign_prompt, campaign_times").eq("id", 1).single();
  if (!st?.campaign_auto) return false;
  const monday = new Date(new Date(`${spDay(now)}T12:00:00Z`).getTime() + 864e5).toISOString().slice(0, 10);
  const { count } = await db.from("campaign_plans").select("id", { count: "exact", head: true }).eq("auto", true).eq("start_date", monday);
  if (count) return false;
  const times = parseTimes(st.campaign_times || "19:00");
  await db.from("campaign_plans").insert({ prompt: st.campaign_prompt || DEFAULT_PROMPT, start_date: monday, days: 7, times: times.length ? times : ["19:00"], auto: true });
  return true;
}
