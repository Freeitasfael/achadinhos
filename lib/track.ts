// Rastreio do clique: funções puras (testadas em track.test.ts)

/** Põe o número do grupo no link curto do post: /r/abc-1f → /r/abc-1f?g=3 */
export function linkForGroup(text: string, groupNum: number | null | undefined): string {
  if (!groupNum) return text;
  return text.replace(/(\/r\/[\w-]+)(?![\w?-])/g, `$1?g=${groupNum}`);
}

/** Prévia de link (WhatsApp/Facebook/Telegram) e robôs não são pessoas clicando */
export function isBot(ua: string | null): boolean {
  if (!ua) return true;
  return /whatsapp\/|facebookexternalhit|facebot|telegrambot|twitterbot|slackbot|discordbot|bot\b|crawler|spider|preview|curl\/|wget|python-requests|node-fetch|undici/i.test(ua);
}

export function deviceOf(ua: string | null): "android" | "iphone" | "pc" | "outro" {
  if (!ua) return "outro";
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod|ios/i.test(ua)) return "iphone";
  if (/windows|macintosh|linux|cros/i.test(ua)) return "pc";
  return "outro";
}

/** IP real do visitante atrás do proxy do Render/Cloudflare */
export function clientIp(h: Headers): string | null {
  const ip = h.get("cf-connecting-ip") || h.get("true-client-ip") || h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip");
  return ip?.trim() || null;
}

/** Faixa de preço usada nas métricas e nos pesos */
export function priceBand(p: number): string {
  if (p < 30) return "até R$ 30";
  if (p < 80) return "R$ 30 a 80";
  if (p < 200) return "R$ 80 a 200";
  if (p < 500) return "R$ 200 a 500";
  return "acima de R$ 500";
}

/** Número legível a partir do id do WhatsApp (5511999998888@s.whatsapp.net → +55 11 99999-8888) */
export function phoneOf(jid: string | null | undefined): string | null {
  if (!jid || !jid.endsWith("@s.whatsapp.net")) return null;
  return jid.split("@")[0].split(":")[0];
}
export function formatPhone(p: string | null): string {
  if (!p) return "número oculto";
  const m = p.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : `+${p}`;
}

/**
 * Peso de cada grupo de posts (categoria, loja, faixa de preço) pelos cliques por post.
 * Suavizado: com poucos posts fica perto de 1 (não decide com pouca informação). Limitado a 0,5–2.
 */
export function weightsFrom(rows: { key: string; posts: number; clicks: number }[], prior = 8) {
  const posts = rows.reduce((a, r) => a + r.posts, 0);
  const clicks = rows.reduce((a, r) => a + r.clicks, 0);
  const avg = posts ? clicks / posts : 0;
  return rows.map((r) => {
    if (!avg) return { ...r, weight: 1 };
    const ctr = (r.clicks + prior * avg) / (r.posts + prior);
    return { ...r, weight: Math.round(Math.min(2, Math.max(0.5, ctr / avg)) * 100) / 100 };
  });
}
