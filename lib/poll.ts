/**
 * Enquete da semana (pedido em 11/12/2026): toda segunda o grupo vota no tipo de oferta que quer.
 * O que ganha sobe na fila a semana toda (multiplica a nota de lib/score.ts); na terça sai o resultado.
 * Os votos chegam criptografados: a chave (secret) fica guardada no banco para o robô conseguir ler.
 */
import crypto from "node:crypto";
import { db } from "./db";
import { spDay, spHour } from "./achado";

export type PollOption = { label: string; cats: string[] };

const OPTIONS: (PollOption & { months?: number[] })[] = [
  { label: "📱 Celulares e eletrônicos", cats: ["celulares", "tech", "informatica", "tv_audio", "games"] },
  { label: "🏠 Casa e cozinha", cats: ["casa", "cozinha", "eletrodomesticos", "dia_a_dia"] },
  { label: "💄 Beleza e perfumes", cats: ["beleza", "perfumaria"] },
  { label: "👟 Moda e tênis", cats: ["calcados", "moda_feminina", "moda_masculina", "acessorios"] },
  { label: "🧸 Bebê e brinquedos", cats: ["bebe", "brinquedos"] },
  { label: "💪 Fitness e saúde", cats: ["fitness", "mercado"] },
  { label: "🐶 Pet", cats: ["pet"] },
  { label: "🔧 Ferramentas e carro", cats: ["ferramentas", "automotivo"] },
  { label: "🎄 Natal", cats: ["natal"], months: [11, 12] },
];

export const QUESTION = "📊 Enquete da semana! Que tipo de oferta vocês mais querem ver essa semana? Vota aí que eu vou atrás 👇";
/** Segunda a partir das 10h; resultado na terça a partir das 10h (horário de São Paulo) */
export const POLL_HOUR = 10;
/** Quanto a nota do 1º e do 2º lugar sobe na semana */
export const BOOST = [1.6, 1.3];

export function optionsFor(d: Date): PollOption[] {
  const month = Number(spDay(d).slice(5, 7));
  return OPTIONS.filter((o) => !o.months || o.months.includes(month)).map(({ label, cats }) => ({ label, cats }));
}

/** Dia da semana em São Paulo (0 = domingo, 1 = segunda) */
export const spWeekday = (d: Date) => new Date(`${spDay(d)}T12:00:00Z`).getUTCDay();

/** Segunda-feira da semana de `d` (dia de São Paulo) */
export function mondayOf(d: Date): string {
  const day = new Date(`${spDay(d)}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** O WhatsApp manda o voto como o "hash" (sha256) do nome da opção: aqui volta para o nome */
export function choicesFromHashes(hashes: Uint8Array[], options: PollOption[]): string[] {
  const byHash = new Map(options.map((o) => [crypto.createHash("sha256").update(o.label).digest("hex"), o.label]));
  return hashes.map((h) => byHash.get(Buffer.from(h).toString("hex"))).filter((x): x is string => !!x);
}

export type Tally = PollOption & { votes: number };
export function tally(options: PollOption[], votes: { choices: string[] }[]): Tally[] {
  return options.map((o) => ({ ...o, votes: votes.filter((v) => v.choices.includes(o.label)).length }))
    .sort((a, b) => b.votes - a.votes);
}

/** Categoria → quanto a nota sobe (1º e 2º lugar, só quem teve voto) */
export function boostFrom(t: Tally[]): Map<string, number> {
  const out = new Map<string, number>();
  t.filter((o) => o.votes > 0).slice(0, BOOST.length).forEach((o, i) => o.cats.forEach((c) => out.set(c, BOOST[i])));
  return out;
}

export function resultText(t: Tally[]): string | null {
  const [first, second] = t;
  if (!first?.votes) return null;
  const n = (v: number) => `${v} voto${v === 1 ? "" : "s"}`;
  return [
    "📊 *Resultado da enquete!*",
    "",
    `🥇 ${first.label} (${n(first.votes)})`,
    ...(second?.votes ? [`🥈 ${second.label} (${n(second.votes)})`] : []),
    "",
    "Pedido anotado: essa semana vem mais disso por aqui 👀",
  ].join("\n");
}

/* ── banco ─────────────────────────────────────────────────────────────── */

type PollRow = { id: string; week: string; group_id: string; wa_msg_id: string | null; question: string; options: PollOption[]; secret: string; result_sent_at: string | null; created_at: string };

/** Enquete mais recente (até 8 dias) e a apuração */
export async function currentPoll(): Promise<{ poll: PollRow; tally: Tally[]; voters: number } | null> {
  const since = new Date(Date.now() - 8 * 864e5).toISOString();
  const { data } = await db.from("polls").select("*").not("wa_msg_id", "is", null).gte("created_at", since)
    .order("created_at", { ascending: false }).limit(1);
  const poll = data?.[0] as PollRow | undefined;
  if (!poll) return null;
  const { data: votes } = await db.from("poll_votes").select("choices").eq("poll_id", poll.id);
  return { poll, tally: tally(poll.options, votes || []), voters: votes?.length ?? 0 };
}

let boostCache: { at: number; map: Map<string, number> } | null = null;
/** Categoria → multiplicador da nota nesta semana (guardado por 10 min) */
export async function pollBoost(): Promise<Map<string, number>> {
  if (!boostCache || Date.now() - boostCache.at > 10 * 60_000) {
    const cur = await currentPoll().catch(() => null);
    boostCache = { at: Date.now(), map: cur ? boostFrom(cur.tally) : new Map() };
  }
  return boostCache.map;
}

/** Busca a enquete pelo id da mensagem (para ler os votos) */
const byMsg = new Map<string, PollRow | null>();
export async function pollByMsgId(id: string): Promise<PollRow | null> {
  if (!byMsg.has(id)) {
    const { data } = await db.from("polls").select("*").eq("wa_msg_id", id).maybeSingle();
    if (!data) return null; // não guarda "não achou": a enquete pode ter acabado de sair
    byMsg.set(id, data as PollRow);
  }
  return byMsg.get(id) ?? null;
}

export async function saveVote(pollId: string, voter: string, choices: string[]) {
  if (!choices.length) await db.from("poll_votes").delete().eq("poll_id", pollId).eq("voter", voter); // tirou o voto
  else await db.from("poll_votes").upsert({ poll_id: pollId, voter, choices, at: new Date().toISOString() }, { onConflict: "poll_id,voter" });
  boostCache = null;
}

type Sender = {
  poll: (jid: string, name: string, values: string[], secret: Uint8Array) => Promise<string | undefined>;
  text: (jid: string, text: string) => Promise<string | undefined>;
};
type Group = { id: string; external_id: string; name: string };

/** Segunda a partir das 10h: manda a enquete para cada grupo de WhatsApp (1 por semana) */
export async function sendWeeklyPoll(groups: Group[], send: Sender, now = new Date()): Promise<number> {
  if (spWeekday(now) !== 1 || spHour(now) < POLL_HOUR || spHour(now) >= 21) return 0;
  const week = mondayOf(now), options = optionsFor(now);
  let sent = 0;
  for (const g of groups) {
    const secret = crypto.randomBytes(32);
    // grava antes de mandar: a outra cópia do robô bate no "1 por semana" e não manda de novo
    const { data, error } = await db.from("polls").insert({ week, group_id: g.id, question: QUESTION, options, secret: secret.toString("base64") })
      .select("id").single();
    if (error || !data) continue;
    try {
      const msgId = await send.poll(g.external_id, QUESTION, options.map((o) => o.label), secret);
      await db.from("polls").update({ wa_msg_id: msgId ?? null }).eq("id", data.id);
      sent++;
    } catch (e) {
      await db.from("polls").delete().eq("id", data.id); // tenta de novo daqui a pouco
      throw e;
    }
  }
  return sent;
}

/** Terça a partir das 10h: conta o resultado no grupo (se alguém votou) */
export async function sendPollResults(groups: Group[], send: Sender, now = new Date()): Promise<number> {
  if (spWeekday(now) !== 2 || spHour(now) < POLL_HOUR || spHour(now) >= 21) return 0;
  const week = mondayOf(now);
  let sent = 0;
  for (const g of groups) {
    const { data: claimed } = await db.from("polls").update({ result_sent_at: new Date().toISOString() })
      .eq("week", week).eq("group_id", g.id).is("result_sent_at", null).not("wa_msg_id", "is", null).select("*");
    const poll = claimed?.[0] as PollRow | undefined;
    if (!poll) continue;
    const { data: votes } = await db.from("poll_votes").select("choices").eq("poll_id", poll.id);
    const text = resultText(tally(poll.options, votes || []));
    if (text) { await send.text(g.external_id, text); sent++; }
  }
  return sent;
}
