/** Envio para WhatsApp (Evolution API) e Telegram (bot oficial) */

export async function sendWhatsApp(groupJid: string, caption: string, imageUrl?: string) {
  const base = process.env.EVOLUTION_URL!;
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
}

export async function listWhatsAppGroups(): Promise<{ id: string; subject: string; size?: number }[]> {
  const res = await fetch(
    `${process.env.EVOLUTION_URL}/group/fetchAllGroups/${process.env.EVOLUTION_INSTANCE}?getParticipants=false`,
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
