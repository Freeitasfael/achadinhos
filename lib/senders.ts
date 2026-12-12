/** Envio para WhatsApp (Baileys interno ou Evolution API) e Telegram (bot oficial) */
import { getBridge } from "./wa-bridge";

/** Sem EVOLUTION_URL = WhatsApp interno (Baileys, mesmo processo). Com EVOLUTION_URL = Evolution API. */
const useEvolution = () => !!process.env.EVOLUTION_URL;

function bridge() {
  const b = getBridge();
  if (!b) throw new Error("WhatsApp interno não está rodando neste processo (use npm run serve)");
  return b;
}

/** No Render o endereço interno vem como "host:porta", sem http:// */
export function evolutionBase(raw = process.env.EVOLUTION_URL || ""): string {
  const u = raw.trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(u) ? u : `http://${u}`;
}

/** Resposta citando a mensagem de alguém (só no WhatsApp interno) */
export async function replyWhatsApp(groupJid: string, text: string, quote: { id: string; participant: string; text: string }, imageUrl?: string) {
  if (useEvolution()) throw new Error("resposta citando só funciona com o WhatsApp interno");
  return bridge().reply(groupJid, text, quote, imageUrl);
}

/** Enquete (só no WhatsApp interno: a Evolution não entrega os votos para o robô) */
export async function sendWhatsAppPoll(groupJid: string, name: string, values: string[], secret: Uint8Array): Promise<string | undefined> {
  if (useEvolution()) throw new Error("enquete só funciona com o WhatsApp interno");
  return bridge().poll(groupJid, name, values, secret);
}

/** Devolve o id da mensagem no WhatsApp, quando disponível */
export async function sendWhatsApp(groupJid: string, caption: string, imageUrl?: string): Promise<string | undefined> {
  if (!useEvolution()) return bridge().send(groupJid, caption, imageUrl);
  const base = evolutionBase();
  const inst = process.env.EVOLUTION_INSTANCE!;
  const headers = { "Content-Type": "application/json", apikey: process.env.EVOLUTION_API_KEY! };
  const res = imageUrl
    ? await fetch(`${base}/message/sendMedia/${inst}`, {
        method: "POST", headers,
        body: JSON.stringify({ number: groupJid, mediatype: "image", media: imageUrl, caption }),
      })
    : await fetch(`${base}/message/sendText/${inst}`, {
        method: "POST", headers, body: JSON.stringify({ number: groupJid, text: caption }),
      });
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${await res.text()}`);
  const body = await res.json().catch(() => null) as { key?: { id?: string } } | null;
  return body?.key?.id;
}

/** Entra num grupo pelo link de convite (só com o WhatsApp direto, sem Evolution) */
export async function joinWhatsAppGroup(code: string) {
  const b = bridge();
  if (useEvolution() || !b.join) throw new Error("entrar por convite só funciona com o WhatsApp direto do robô");
  return b.join(code);
}

export async function listWhatsAppGroups(): Promise<{ id: string; subject: string; size?: number }[]> {
  if (!useEvolution()) return bridge().groups();
  const res = await fetch(
    `${evolutionBase()}/group/fetchAllGroups/${process.env.EVOLUTION_INSTANCE}?getParticipants=false`,
    { headers: { apikey: process.env.EVOLUTION_API_KEY! } }
  );
  if (!res.ok) throw new Error(`Evolution ${res.status}`);
  return res.json();
}

export async function sendTelegram(chatId: string, caption: string, imageUrl?: string) {
  const t = process.env.TELEGRAM_BOT_TOKEN!;
  const res = imageUrl
    ? await fetch(`https://api.telegram.org/bot${t}/sendPhoto`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, photo: imageUrl, caption }),
      })
    : await fetch(`https://api.telegram.org/bot${t}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: caption }),
      });
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${await res.text()}`);
}
