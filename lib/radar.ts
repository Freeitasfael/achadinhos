/**
 * Radar de concorrentes (pedido em 11/12/2026): o número do robô participa de grupos de ofertas de outras pessoas.
 * Nos grupos escolhidos, o robô guarda os posts que têm link de loja e mostra no painel.
 * "Copiar" (por botão, ou sozinho se o grupo estiver no automático) troca o link pelo NOSSO e põe o produto na nossa fila:
 *  - produto:        só o produto (nosso texto e nossa foto)
 *  - produto_texto:  o texto deles com o nosso link (foto do produto)
 *  - texto_imagem:   o texto e a foto deles, só trocando o link
 * Tudo entra na FILA: o ritmo de envio não muda (o radar não manda nada direto para o grupo).
 */
import type { WAMessage, WASocket } from "baileys";
import { db } from "./db";
import type { Marketplace, RawOffer } from "./db";

export type Store = "shopee" | "mercadolivre" | "amazon";
export const MODES = { produto: "Só o produto (nosso texto e nossa foto)", produto_texto: "Produto + texto deles (com o nosso link)", texto_imagem: "Texto + imagem deles (só troca o link)" } as const;
export type RadarMode = keyof typeof MODES;

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
export function storeOf(url: string): Store | null {
  const host = (() => { try { return new URL(url).hostname.toLowerCase(); } catch { return ""; } })();
  if (/(^|\.)shopee\.com\.br$|(^|\.)shp\.ee$/.test(host)) return "shopee";
  if (/(^|\.)mercadolivre\.com(\.br)?$|(^|\.)meli\.la$|(^|\.)mercadolibre\.com$/.test(host)) return "mercadolivre";
  if (/(^|\.)amazon\.com\.br$|(^|\.)amzn\.to$|^a\.co$|(^|\.)amzn\.com$/.test(host)) return "amazon";
  return null;
}
/** Links de loja do texto (sem repetir) */
export function storeLinks(text: string): { store: Store; url: string }[] {
  const seen = new Set<string>();
  const out: { store: Store; url: string }[] = [];
  for (const raw of text.match(URL_RE) || []) {
    const url = raw.replace(/[.,;:!?*_~]+$/, "");
    const store = storeOf(url);
    if (store && !seen.has(url)) { seen.add(url); out.push({ store, url }); }
  }
  return out;
}

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
/** "De R$ 199,90 por R$ 99,90" → preço 99,90 e preço cheio 199,90 */
export function parsePrices(text: string): { price?: number; listPrice?: number } {
  const vals = [...text.matchAll(/R\$\s*([\d.]+(?:,\d{1,2})?)/gi)].map((m) => num(m[1])).filter((n) => n > 0 && n < 100000);
  if (!vals.length) return {};
  const price = Math.min(...vals), max = Math.max(...vals);
  return { price, listPrice: max > price * 1.05 ? max : undefined };
}

/** Nome do produto: a 1ª linha que não é preço, link, cupom ou chamada */
export function guessTitle(text: string): string {
  for (const line of text.split("\n")) {
    const l = line.replace(URL_RE, "").replace(/[*_~`]/g, "").replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").trim();
    if (l.length < 8) continue;
    if (/R\$|cupom|link|compre|clique|aproveite|oferta|promo[cç][aã]o|achadinho|corre|desconto de|^de\b|^por\b/i.test(l) && l.length < 40) continue;
    return l.slice(0, 120);
  }
  return "Produto";
}

/** O texto deles com o nosso link no lugar dos deles (e sem o convite do grupo deles) */
export function swapText(text: string, ourLink: string): string {
  let used = false;
  const out = text.split("\n")
    .filter((l) => !/chat\.whatsapp\.com|entre no (nosso )?grupo|grupo vip|t\.me\//i.test(l))
    .map((l) => l.replace(URL_RE, (u) => {
      if (!storeOf(u.replace(/[.,;:!?*_~]+$/, ""))) return u;
      if (used) return ""; // 1 produto por post: o 2º link da loja some
      used = true; return ourLink;
    }).replace(/[ \t]+$/, ""))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return used ? out : `${out}\n\n👉 ${ourLink}`;
}

/** Shopee: ".../Nome-i.123.456" ou "/product/123/456" → loja e item */
export function shopeeIds(url: string): { shopId: string; itemId: string } | null {
  const m = url.match(/-i\.(\d+)\.(\d+)/) ?? url.match(/\/product\/(\d+)\/(\d+)/) ?? url.match(/\/(\d{3,})\/(\d{5,})(?:[/?]|$)/);
  return m ? { shopId: m[1], itemId: m[2] } : null;
}

/** Segue os redirecionamentos de link curto (s.shopee, amzn.to, meli.la) até a página do produto */
export async function resolveUrl(url: string): Promise<string> {
  let cur = url;
  for (let i = 0; i < 6; i++) {
    const r = await fetch(cur, { redirect: "manual", signal: AbortSignal.timeout(12000), headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36" } }).catch(() => null);
    const loc = r?.headers.get("location");
    if (!r || r.status < 300 || r.status >= 400 || !loc) break;
    cur = new URL(loc, cur).toString();
  }
  return cur;
}

// ---------- captura (dentro do WhatsApp) ----------
let watched: { at: number; map: Map<string, { mode: RadarMode; auto: boolean; name: string | null }> } | null = null;
async function watchedGroups() {
  if (!watched || Date.now() - watched.at > 60_000) {
    const { data } = await db.from("radar_groups").select("jid, mode, auto, name").eq("active", true);
    watched = { at: Date.now(), map: new Map((data || []).map((g) => [g.jid, { mode: g.mode as RadarMode, auto: !!g.auto, name: g.name }])) };
  }
  return watched.map;
}
export function clearRadarCache() { watched = null; }

/** Chamado a cada mensagem de grupo: se for de um grupo seguido e tiver link de loja, guarda */
export async function radarCapture(sock: WASocket, m: WAMessage): Promise<boolean> {
  const chat = m.key.remoteJid;
  if (!chat?.endsWith("@g.us") || m.key.fromMe || !m.message || !m.key.id) return false;
  const g = (await watchedGroups()).get(chat);
  if (!g) return false;
  const msg = m.message;
  const text = msg.conversation ?? msg.extendedTextMessage?.text ?? msg.imageMessage?.caption ?? msg.videoMessage?.caption ?? "";
  const links = storeLinks(text);
  if (!links.length) return true; // conversa, figurinha… não interessa
  let image_url: string | null = null;
  // foto: no modo "texto + imagem", e no ML/Amazon (a loja não dá a foto sem abrir a página)
  if (msg.imageMessage && (g.mode === "texto_imagem" || links[0].store !== "shopee")) {
    try {
      const { downloadMediaMessage } = await import("baileys");
      const buf = await downloadMediaMessage(m, "buffer", {}, { logger: undefined as never, reuploadRequest: sock.updateMediaMessage });
      const path = `radar/${m.key.id}.jpg`;
      const up = await db.storage.from("posts").upload(path, buf as Buffer, { contentType: "image/jpeg", upsert: true });
      if (!up.error) image_url = db.storage.from("posts").getPublicUrl(path).data.publicUrl;
    } catch { /* sem foto: segue só com o texto */ }
  }
  const { price, listPrice } = parsePrices(text);
  await db.from("radar_posts").upsert({
    group_jid: chat, msg_id: m.key.id, sender: m.pushName ?? null, text: text.slice(0, 4000), image_url, links,
    store: links[0].store, title: guessTitle(text), price: price ?? null, list_price: listPrice ?? null,
    status: g.auto ? "pendente" : "novo", mode: g.mode,
  }, { onConflict: "group_jid,msg_id", ignoreDuplicates: true });
  return true;
}

// ---------- cópia para a nossa fila ----------
export type RadarPost = { id: string; group_jid: string; text: string | null; image_url: string | null; links: { store: Store; url: string }[];
  store: Store | null; title: string | null; price: number | null; list_price: number | null; mode: RadarMode | null };

/** Produto mínimo a partir do post (quando não dá para ler a loja direto: ML e Amazon nos modos com texto deles) */
export function rawFromPost(p: RadarPost, marketplace: Marketplace, externalId: string, url: string, affiliateUrl: string): RawOffer | null {
  if (!p.price) return null;
  return {
    marketplace, externalId, url, affiliateUrl, title: p.title || "Produto", price: Number(p.price),
    listPrice: p.list_price ? Number(p.list_price) : undefined, imageUrl: p.image_url ?? undefined,
    seller: { externalId: `radar-${marketplace}` },
  };
}

/** Depois que a oferta entrou na fila: aplica o texto/foto deles conforme o modo */
export async function applyMode(p: RadarPost, offerId: string) {
  const mode = p.mode ?? "produto";
  if (mode === "produto") { await db.from("offers").update({ radar_post_id: p.id }).eq("id", offerId); return; }
  const { data: o } = await db.from("offers").select("post_text").eq("id", offerId).single();
  const ourLink = o?.post_text?.match(/https?:\/\/\S+\/r\/[\w-]+/)?.[0];
  if (!ourLink || !p.text) return;
  await db.from("offers").update({
    radar_post_id: p.id, post_text: swapText(p.text, ourLink), ai_text_status: "skip", // a IA não reescreve o texto deles
    ...(mode === "texto_imagem" && p.image_url ? { ai_image_url: p.image_url, ai_image_status: "ok" } : {}),
  }).eq("id", offerId);
}

export async function markPost(id: string, fields: Record<string, unknown>) {
  await db.from("radar_posts").update(fields).eq("id", id);
}

/** Pega até N posts pendentes de certas lojas (cada cópia do robô reserva os seus) */
export async function claimPending(stores: Store[], n = 3): Promise<RadarPost[]> {
  const { data } = await db.from("radar_posts").select("*").eq("status", "pendente").in("store", stores).order("created_at").limit(n);
  const out: RadarPost[] = [];
  for (const p of data || []) {
    const { data: ok } = await db.from("radar_posts").update({ status: "copiado" }).eq("id", p.id).eq("status", "pendente").select("id");
    if (ok?.length) out.push(p as RadarPost);
  }
  return out;
}
