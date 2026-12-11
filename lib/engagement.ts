/**
 * Engajamento nos grupos: quem reage, responde, escreve, entra e sai — pelo número, quando o WhatsApp informa.
 * Só lê o que chega ao robô (não manda nada). Grava em lote a cada 30 s para não pesar no banco.
 * Dado pessoal: o grupo precisa ter o aviso na descrição (texto na tela Desempenho).
 */
import type { WAMessage, WASocket } from "baileys";
import { db } from "./db";
import { phoneOf } from "./track";
import { offerGroups } from "./perf";
import { onGroupText } from "./requests";
import { radarCapture } from "./radar";

type Row = { group_id: string; jid: string; phone: string | null; kind: string; emoji?: string | null; target_msg_id?: string | null; at: string; name?: string | null };

let groupIds = new Map<string, string>(); // jid do grupo → id no banco
let groupsAt = 0;
const buffer: Row[] = [];

async function groupId(jid: string) {
  if (Date.now() - groupsAt > 10 * 60_000) {
    // SÓ os grupos de ofertas (ligados a uma fila ativa). Grupos pessoais nunca são lidos.
    groupIds = new Map((await offerGroups()).filter((g) => g.channel === "whatsapp").map((g) => [g.external_id, g.id])); groupsAt = Date.now();
  }
  return groupIds.get(jid);
}

/** Número de quem fez a ação: direto, pelo campo alternativo ou pelo mapa LID→número do próprio WhatsApp */
async function resolvePhone(sock: WASocket, jid: string, alt?: string | null) {
  const direct = phoneOf(jid) ?? phoneOf(alt);
  if (direct || !jid.endsWith("@lid")) return direct;
  try { return phoneOf(await sock.signalRepository.lidMapping.getPNForLID(jid)); } catch { return null; }
}

async function onMessage(sock: WASocket, m: WAMessage) {
  const chat = m.key.remoteJid;
  if (!chat?.endsWith("@g.us") || m.key.fromMe || !m.message) return;
  // grupo de concorrente seguido no Radar: só guarda o post (não conta como engajamento nosso)
  if (await radarCapture(sock, m).catch((e) => { console.log("[radar]", (e as Error).message); return false; })) return;
  const gid = await groupId(chat); if (!gid) return;
  const jid = m.key.participant; if (!jid) return;
  const phone = await resolvePhone(sock, jid, (m.key as { participantAlt?: string }).participantAlt);
  const at = new Date(Number(m.messageTimestamp || 0) * 1000 || Date.now()).toISOString();
  const msg = m.message;
  const reaction = msg.reactionMessage;
  const ctx = msg.extendedTextMessage?.contextInfo ?? msg.imageMessage?.contextInfo ?? msg.stickerMessage?.contextInfo;
  if (reaction) {
    if (!reaction.text) return; // reação removida
    buffer.push({ group_id: gid, jid, phone, kind: "reaction", emoji: reaction.text, target_msg_id: reaction.key?.id, at, name: m.pushName });
  } else if (ctx?.stanzaId) {
    buffer.push({ group_id: gid, jid, phone, kind: "reply", target_msg_id: ctx.stanzaId, at, name: m.pushName });
  } else if (!msg.protocolMessage && !msg.senderKeyDistributionMessage) {
    buffer.push({ group_id: gid, jid, phone, kind: "message", at, name: m.pushName });
  }
  // pedido por resposta ("procuro air fryer"): o robô busca e responde depois (lib/requests.ts)
  const text = msg.conversation ?? msg.extendedTextMessage?.text;
  if (text && m.key.id) await onGroupText(gid, jid, m.pushName ?? null, m.key.id, text).catch((e) => console.log("[pedido]", (e as Error).message));
}

async function flush() {
  if (!buffer.length) return;
  const rows = buffer.splice(0, buffer.length);
  // liga reação/resposta ao post (pelo id da mensagem enviada)
  const targets = [...new Set(rows.map((r) => r.target_msg_id).filter(Boolean))] as string[];
  const offers = new Map<string, string>();
  if (targets.length) {
    const { data } = await db.from("sends").select("wa_msg_id, offer_id").in("wa_msg_id", targets);
    for (const s of data || []) offers.set(s.wa_msg_id, s.offer_id);
  }
  const { error } = await db.from("interactions").insert(rows.map(({ name: _n, ...r }) => ({ ...r, offer_id: r.target_msg_id ? offers.get(r.target_msg_id) ?? null : null })));
  if (error) console.log("[engajamento] erro ao gravar:", error.message);
  // membro: último sinal de vida, nome e número
  const members = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const k = `${r.group_id}|${r.jid}`;
    const cur = members.get(k) ?? { group_id: r.group_id, jid: r.jid };
    members.set(k, { ...cur, last_seen_at: r.at, ...(r.phone ? { phone: r.phone } : {}), ...(r.name ? { name: r.name } : {}),
      ...(r.kind === "join" ? { joined_at: r.at, left_at: null } : {}), ...(r.kind === "leave" ? { left_at: r.at } : {}) });
  }
  for (const m of members.values()) await db.from("members").upsert(m, { onConflict: "group_id,jid" });
}

/** Liga os ouvintes no socket do WhatsApp (chamado a cada conexão) */
export function attachEngagement(sock: WASocket) {
  sock.ev.on("messages.upsert", ({ messages, type }) => {
    if (type !== "notify") return;
    for (const m of messages) onMessage(sock, m).catch(() => {});
  });
  sock.ev.on("group-participants.update", async ({ id, participants, action }) => {
    if (action !== "add" && action !== "remove") return;
    const gid = await groupId(id); if (!gid) return;
    const at = new Date().toISOString();
    for (const p of participants) {
      const jid = typeof p === "string" ? p : p.id;
      const phone = await resolvePhone(sock, jid, typeof p === "string" ? null : p.phoneNumber);
      buffer.push({ group_id: gid, jid, phone, kind: action === "add" ? "join" : "leave", at });
    }
  });
}

/** Lista de membros atual (nome, número) ao sincronizar os grupos */
export async function saveMembers(sock: WASocket, groupJid: string, participants: { id: string; phoneNumber?: string; lid?: string }[]) {
  const gid = await groupId(groupJid); if (!gid) return;
  const rows = [];
  for (const p of participants) rows.push({ group_id: gid, jid: p.id, phone: await resolvePhone(sock, p.id, p.phoneNumber) });
  for (let i = 0; i < rows.length; i += 500) {
    // só preenche o número; não mexe em nome/datas já gravados
    await db.from("members").upsert(rows.slice(i, i + 500), { onConflict: "group_id,jid" });
  }
}

setInterval(() => { flush().catch((e) => console.log("[engajamento]", e)); }, 30_000).unref?.();
