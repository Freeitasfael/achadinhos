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
import { parseRadarCoupon, radarCouponLines, type RadarCoupon } from "./radar-coupons";
import { addCouponToPost } from "./product-coupon";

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

/**
 * O texto deles com o NOSSO link. Nenhum link deles sobra: o 1º vira o nosso link do produto,
 * o de resgate de cupom vira o nosso (se a gente tiver gerado) e todo o resto sai — inclusive o site deles.
 * Linha que ficou só com "Resgate aqui:" (sem link) também sai.
 */
export function swapText(text: string, ourLink: string, ourVoucher?: { theirs: string; ours: string } | null): string {
  let used = false;
  const out = text.split("\n")
    .filter((l) => !/chat\.whatsapp\.com|entre no (nosso )?grupo|grupo vip|t\.me\//i.test(l))
    .flatMap((l) => {
      const had = (l.match(URL_RE) || []).length;
      const nl = l.replace(URL_RE, (raw) => {
        const u = raw.replace(/[.,;:!?*_~]+$/, "");
        if (ourVoucher && u === ourVoucher.theirs) return ourVoucher.ours;
        if (!used && !/resgat|cupom|cupons/i.test(l)) { used = true; return ourLink; }
        return ""; // link deles: some
      }).replace(/[ \t]+$/, "");
      if (had && !(nl.match(URL_RE) || []).length && nl.replace(/[\p{P}\p{S}\s]/gu, "").length < 40) return []; // sobrou só o rótulo
      return [nl];
    })
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return used ? out : `${out}\n\n👉 ${ourLink}`;
}

/** Links que não são de loja nem de grupo (ex.: o site do concorrente, que leva ao produto) */
export function otherLinks(text: string): string[] {
  return (text.match(URL_RE) || []).map((u) => u.replace(/[.,;:!?*_~]+$/, ""))
    .filter((u) => !storeOf(u) && !/chat\.whatsapp\.com|t\.me\/|wa\.me\/|instagram\.com|youtube\.com|tiktok\.com/i.test(u));
}

/** Página do site do concorrente → link da loja do produto principal (dado padrão "Product" da página; não clica em nada) */
export async function landingStoreLink(url: string): Promise<{ store: Store; url: string } | null> {
  const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(10000), headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36" } }).catch(() => null);
  if (!r?.ok) return null;
  const direct = storeOf(r.url); if (direct) return { store: direct, url: r.url }; // redirecionou direto para a loja
  const html = (await r.text()).slice(0, 400_000);
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      for (const it of Array.isArray(j) ? j : [j]) {
        const u = it?.["@type"] === "Product" ? (Array.isArray(it.offers) ? it.offers[0]?.url : it.offers?.url) : null;
        const s = u ? storeOf(u) : null;
        if (s) return { store: s, url: u };
      }
    } catch { /* bloco quebrado: tenta o próximo */ }
  }
  return null;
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
  let links = storeLinks(text);
  const coupon = parseRadarCoupon(text);
  // sem link de loja: o concorrente pode usar o site dele (ofertas.xxx.com/p/123) — descobre o produto da loja por trás
  if (!links.length || (coupon?.voucherUrl && links.length === 1 && links[0].url === coupon.voucherUrl)) {
    const other = otherLinks(text)[0];
    const l = other ? await landingStoreLink(other).catch(() => null) : null;
    if (l) links = [l, ...links];
  }
  if (!links.length && !coupon) return true; // conversa, figurinha… não interessa
  const product = links.find((l) => l.url !== coupon?.voucherUrl);
  let image_url: string | null = null;
  // foto: no modo "texto + imagem", e no ML/Amazon (a loja não dá a foto sem abrir a página)
  if (product && msg.imageMessage && (g.mode === "texto_imagem" || product.store !== "shopee")) {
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
    group_jid: chat, msg_id: m.key.id, sender: m.pushName ?? null, text: text.slice(0, 4000), image_url,
    links: product ? [product, ...links.filter((l) => l !== product)] : links,
    store: product?.store ?? links[0]?.store ?? null, title: guessTitle(text), price: price ?? null, list_price: listPrice ?? null,
    // só cupom (sem produto): guarda o cupom, não tem o que copiar
    status: product ? (g.auto ? "pendente" : "novo") : "ignorado", mode: g.mode, coupon: coupon ?? null,
  }, { onConflict: "group_jid,msg_id", ignoreDuplicates: true });
  return true;
}

// ---------- cópia para a nossa fila ----------
export type RadarPost = { id: string; group_jid: string; text: string | null; image_url: string | null; links: { store: Store; url: string }[];
  store: Store | null; title: string | null; price: number | null; list_price: number | null; mode: RadarMode | null; coupon?: RadarCoupon | null };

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
  // cupom mais novo (o nosso link de resgate é gerado depois da captura)
  const { data: fresh } = await db.from("radar_posts").select("coupon").eq("id", p.id).single();
  const c = (fresh?.coupon ?? p.coupon ?? null) as RadarCoupon | null;
  const { data: o } = await db.from("offers").select("post_text, price").eq("id", offerId).single();
  if (mode === "produto") {
    const lines = c && o?.post_text ? radarCouponLines(c, Number(o.price), c.ourVoucher) : [];
    await db.from("offers").update({ radar_post_id: p.id, ...(lines.length ? { post_text: addCouponToPost(o!.post_text!, lines) } : {}) }).eq("id", offerId);
    return;
  }
  const ourLink = o?.post_text?.match(/https?:\/\/\S+\/r\/[\w-]+/)?.[0];
  if (!ourLink || !p.text) return;
  const voucher = c?.voucherUrl && c.ourVoucher ? { theirs: c.voucherUrl, ours: c.ourVoucher } : null;
  await db.from("offers").update({
    radar_post_id: p.id, post_text: swapText(p.text, ourLink, voucher), ai_text_status: "skip", // a IA não reescreve o texto deles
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
