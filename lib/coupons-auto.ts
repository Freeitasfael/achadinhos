/**
 * Cupons automáticos (pedido em 11/12/2026):
 * - Mercado Livre: o robô do PC lê a página de cupons (no máximo a cada 6 h) → cupons "Aplicar" (sem código).
 * - Shopee: campanhas oficiais da API de afiliados (shopeeOfferV2), já com o link de afiliado.
 * - Amazon: não mostra cupons sem login → continua o cadastro à mão (os marcados "Funciona").
 * Uma vez por dia, no horário escolhido, monta 1 post por loja na ordem Shopee → Mercado Livre → Amazon,
 * cada um com a imagem tema da loja, como campanhas (rascunho para aprovar, ou já aprovadas se o usuário quiser).
 */
import { db } from "./db";
import { brl } from "./text";
import { aiImage } from "./ai";
import { spDay, spHour } from "./achado";

export type MlCoupon = {
  ext_id: string; title: string; discount: string; scope: string; min_value: number | null; max_discount: number | null;
  valid_until: string | null; almost_gone: boolean;
};

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const money = (s?: string) => (s ? Number(s.replace(/\./g, "").replace(",", ".")) : null);

/** "Vence 31 de dezembro" / "Vence hoje" → fim do dia (horário de Brasília) */
export function parseVence(text: string, now = new Date()): string | null {
  const today = spDay(now);
  const end = (day: string) => new Date(`${day}T23:59:00-03:00`).toISOString();
  if (/vence hoje|acaba hoje/i.test(text)) return end(today);
  if (/vence amanh/i.test(text)) return end(new Date(new Date(`${today}T12:00:00Z`).getTime() + 864e5).toISOString().slice(0, 10));
  const m = text.match(/vence (?:em )?(\d{1,2}) de ([a-zç]+)/i);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[2].toLowerCase());
  if (mi < 0) return null;
  let y = Number(today.slice(0, 4));
  if (mi + 1 < Number(today.slice(5, 7))) y++; // "Vence 2 de janeiro" lido em dezembro
  return end(`${y}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
}

/** Texto de um cartão de cupom do ML (linhas do innerText) → cupom */
export function parseMlCoupon(lines: string[], now = new Date()): MlCoupon | null {
  const l = lines.map((s) => s.trim()).filter(Boolean);
  const title = l[0];
  const joined = l.join(" ");
  const m = title?.match(/^(R\$\s?[\d.,]+|\d+(?:,\d+)?%)\s*OFF\s*(?:em\s+)?(.*)$/i);
  if (!m) return null;
  const min = /sem compra m[ií]nima/i.test(joined) ? null : money(joined.match(/Compra m[ií]nima\s*R\$\s*([\d.,]+)/i)?.[1]);
  const max = money(joined.match(/Limite de\s*R\$\s*([\d.,]+)/i)?.[1]);
  const discount = m[1].replace(/R\$\s?/, "R$ ");
  return {
    ext_id: `${title}|${min ?? 0}|${max ?? 0}`.toLowerCase(), title, discount, scope: m[2].trim(),
    min_value: min, max_discount: max, valid_until: parseVence(joined, now), almost_gone: /esgotando/i.test(joined),
  };
}

/** Quanto o cupom vale de verdade: desconto na compra mínima dividido pela compra mínima (mais = melhor) */
export function couponValue(c: { discount: string | null; min_value: number | null; max_discount: number | null; title?: string | null }): number {
  if (!c.discount) return 0;
  const min = c.min_value ?? 0;
  const pct = c.discount.match(/([\d,]+)\s*%/);
  const benefit = pct ? Math.min(c.max_discount ?? Infinity, (Number(pct[1].replace(",", ".")) / 100) * Math.max(min, 100)) : money(c.discount.replace(/[^\d.,]/g, "")) ?? 0;
  if (benefit < 10) return 0; // R$ 5 de desconto não vale um post
  // "10% OFF" sem dizer onde vale = cupom de uma loja só (o cartão não diz qual): confunde no grupo
  if (c.title != null && !/OFF\s*\S/i.test(c.title)) return 0;
  if (/primeira compra/i.test(c.title || "")) return 0; // só vale para quem nunca comprou
  const broad = /multicategoria|todo o site|qualquer/i.test(c.title || "") ? 1.5 : 1;
  return (benefit / Math.max(min, 50)) * broad;
}

/** Guarda os cupons lidos: novos entram, os que sumiram da loja saem de "Funcionando" */
export async function saveAutoCoupons(store: "mercadolivre" | "shopee", list: {
  ext_id: string; title: string; discount?: string | null; description?: string | null; min_value?: number | null; max_discount?: number | null;
  valid_until?: string | null; almost_gone?: boolean; link?: string | null; image_url?: string | null;
}[]) {
  const now = new Date().toISOString();
  // o mesmo cupom aparece em mais de uma seção da página: 1 vez só
  list = [...new Map(list.map((c) => [c.ext_id.slice(0, 200), c])).values()];
  if (list.length) {
    const { error } = await db.from("coupons").upsert(list.map((c) => ({
      store, source: "auto", status: "valid", tested_at: now, seen_at: now, code: null,
      ext_id: c.ext_id.slice(0, 200), title: c.title.slice(0, 120), discount: c.discount?.slice(0, 20) ?? null,
      description: c.description?.slice(0, 140) ?? null, min_value: c.min_value ?? null, max_discount: c.max_discount ?? null,
      valid_until: c.valid_until ?? null, almost_gone: !!c.almost_gone, link: c.link ?? null, image_url: c.image_url ?? null,
    })), { onConflict: "store,ext_id" });
    if (error) throw new Error(`cupons: ${error.message}`);
  }
  // não apareceu nesta leitura (e a leitura veio com cupons) → acabou
  if (list.length) await db.from("coupons").update({ status: "expired" }).eq("store", store).eq("source", "auto").eq("status", "valid").lt("seen_at", now);
  return list.length;
}

type Row = { store: string; code: string | null; title: string | null; discount: string | null; description: string | null; min_value: number | null;
  max_discount: number | null; valid_until: string | null; almost_gone: boolean | null; link: string | null; status: string;
  source?: string | null; seen_count?: number | null };

/** Códigos do ML vistos nos grupos de ofertas hoje (2+ vezes = está rodando de verdade) */
function radarCodeLines(rows: Row[]): string[] {
  const list = rows.filter((r) => r.source === "radar" && r.code && (r.seen_count ?? 1) >= 2)
    .sort((a, b) => (b.seen_count ?? 1) - (a.seen_count ?? 1)).slice(0, 5);
  if (!list.length) return [];
  return ["🔑 *Códigos que estão rodando hoje* (copie e cole no carrinho; muitos valem só em itens selecionados):",
    ...list.map((r) => `• \`\`\`${r.code}\`\`\`${r.discount ? ` — ${r.discount} OFF` : ""}`), ""];
}

const STORE_NAME: Record<string, string> = { shopee: "Shopee", mercadolivre: "Mercado Livre", amazon: "Amazon" };
const until = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }) : null);

/** Texto do post de cupons de uma loja (null = nada bom para postar) */
/** Produto aprovado com cupom aplicável na página (link de afiliado: dá comissão) */
export type CouponProduct = { title: string; price: number; coupon_price: number | null; coupon_text: string; link: string };

/** Link curto do post da oferta (/r/...) */
export const postLink = (text: string | null) => text?.match(/https?:\/\/\S+\/r\/\S+/)?.[0] ?? null;

function productLines(list: CouponProduct[]): string[] {
  if (!list.length) return [];
  return ["🛍️ *Produtos com cupom aplicável* (link direto, o cupom aparece na página):", "",
    ...list.flatMap((p) => [
      `🔸 ${p.title.slice(0, 70)}`,
      p.coupon_price ? `De ${brl(p.price)} por *${brl(p.coupon_price)}* com o cupom` : p.coupon_text.replace(/^🎟️\s*/, ""),
      `👉 ${p.link}`, ""]),
  ];
}

export function couponsPost(store: string, rows: Row[], pageLink?: string | null, products: CouponProduct[] = []): string | null {
  if (store === "shopee") {
    const list = rows.filter((r) => r.link).slice(0, 4);
    if (!list.length) return null;
    return [
      "🧡 *Cupons e ofertas da Shopee de hoje*", "",
      "Campanhas oficiais valendo agora. Na página, pegue os cupons antes de fechar o carrinho:", "",
      ...list.flatMap((r) => [`🔸 *${(r.title || r.description || "").trim()}*${r.valid_until ? ` (até ${until(r.valid_until)})` : ""}`, `👉 ${r.link}`, ""]),
      "_Cupom tem limite de uso: pode esgotar rápido._",
    ].join("\n").trim();
  }
  if (store === "mercadolivre") {
    const list = [...rows].filter((r) => r.source !== "radar").sort((a, b) => couponValue(b) - couponValue(a)).filter((r) => couponValue(r) > 0).slice(0, 5);
    const codes = radarCodeLines(rows);
    if (!list.length && !products.length && !codes.length) return null;
    if (!list.length) return ["💛 *Cupons do Mercado Livre de hoje*", "", ...codes, ...productLines(products), "_Cupom tem limite de uso: pode esgotar rápido._"].join("\n").trim();
    const line = (r: Row) => {
      const scope = (r.title || "").replace(/^.*?OFF\s*(em\s+)?/i, "").trim();
      const rules = [r.min_value ? `acima de ${brl(r.min_value)}` : "sem compra mínima", r.max_discount && /%/.test(r.discount || "") ? `limite ${brl(r.max_discount)}` : null].filter(Boolean).join(" · ");
      return `🎟️ *${r.discount} OFF*${scope ? ` em ${scope}` : ""} — ${rules}${r.almost_gone ? " ⚠️ esgotando" : ""}`;
    };
    return [
      "💛 *Cupons do Mercado Livre de hoje*", "",
      ...list.map(line), "",
      "É só ativar: entre na página, toque em *Aplicar* no cupom e o desconto entra sozinho no carrinho 👇",
      `👉 ${pageLink || "https://www.mercadolivre.com.br/cupons"}`, "",
      ...codes,
      ...productLines(products),
      "_Cupom tem limite de uso: pode esgotar rápido._",
    ].join("\n").trim();
  }
  const list = rows.filter((r) => r.code).slice(0, 4);
  if (!list.length) return null;
  return [
    "🧡 *Cupons da Amazon*", "",
    ...list.flatMap((r) => [
      `🎟️ \`\`\`${r.code}\`\`\` ${[r.discount && `${r.discount} OFF`, r.min_value && `acima de ${brl(r.min_value)}`].filter(Boolean).join(" ")}`.trim(),
      ...(r.description ? [r.description] : []), ...(r.link ? [`👉 ${r.link}`] : []), "",
    ]),
    "_Cupom tem limite de uso: pode esgotar rápido._",
  ].join("\n").trim();
}

/** Imagem tema de cada loja (gerada 1 vez com IA e reaproveitada; dá para trocar na tela Cupons) */
const THEME: Record<string, string> = {
  shopee: "bright orange and white palette, shopping bags and discount tickets, festive confetti. Headline: \"CUPONS SHOPEE\"",
  mercadolivre: "bright yellow and blue palette, delivery boxes and discount tickets, festive confetti. Headline: \"CUPONS MERCADO LIVRE\"",
  amazon: "dark navy and orange palette, cardboard boxes and discount tickets. Headline: \"CUPONS AMAZON\"",
};
export async function themeImage(store: string): Promise<string | null> {
  const { data: st } = await db.from("settings").select("coupon_images").eq("id", 1).single();
  const imgs = (st?.coupon_images || {}) as Record<string, string>;
  if (imgs[store]) return imgs[store];
  try {
    const img = await aiImage(`Square promotional banner for a Brazilian WhatsApp deals group about store coupons. ${THEME[store]}, written in big bold perfectly spelled letters, no other words. Modern flat illustration, vibrant, high contrast. No logos, no people.`);
    const path = `cupons/${store}-${Date.now()}.${img.type.includes("png") ? "png" : "jpg"}`;
    const up = await db.storage.from("posts").upload(path, img.bytes, { contentType: img.type, upsert: true });
    if (up.error) return null;
    const url = db.storage.from("posts").getPublicUrl(path).data.publicUrl;
    await db.from("settings").update({ coupon_images: { ...imgs, [store]: url } }).eq("id", 1);
    return url;
  } catch { return null; }
}

/** Todo dia, no horário escolhido: monta os posts de cupons (Shopee → ML → Amazon, 15 min entre eles) */
/** Até 3 produtos do ML com cupom na página, aprovados nas últimas 24 h (maior economia primeiro) */
export async function couponProducts(now = new Date(), max = 3): Promise<CouponProduct[]> {
  const { data } = await db.from("offers").select("price, coupon_price, coupon_text, post_text, status, products(title)")
    .not("coupon_text", "is", null).in("status", ["queued", "sent"]).gte("created_at", new Date(now.getTime() - 864e5).toISOString()).limit(50);
  type O = { price: number; coupon_price: number | null; coupon_text: string; post_text: string | null; products: { title: string } | null };
  const seen = new Set<string>();
  return ((data || []) as unknown as O[])
    .map((o) => ({ title: o.products?.title ?? "", price: Number(o.price), coupon_price: o.coupon_price == null ? null : Number(o.coupon_price), coupon_text: o.coupon_text, link: postLink(o.post_text) ?? "" }))
    .filter((p) => p.link && p.title && !seen.has(p.title) && seen.add(p.title))
    .sort((a, b) => (b.coupon_price ? b.price - b.coupon_price : 0) - (a.coupon_price ? a.price - a.coupon_price : 0))
    .slice(0, max);
}

export async function dailyCouponPosts(now = new Date(), force = false) {
  const { data: st } = await db.from("settings").select("coupons_auto, coupons_approve, coupons_hour, coupons_last, ml_coupons_link").eq("id", 1).single();
  const today = spDay(now);
  if (!force) {
    if (!st?.coupons_auto || spHour(now) < (st.coupons_hour ?? 11) || spHour(now) >= 21) return 0;
    if (st.coupons_last === today) return 0;
    // reserva o dia (duas cópias do robô não montam duas vezes)
    const { data: claimed } = await db.from("settings").update({ coupons_last: today }).eq("id", 1)
      .or(`coupons_last.is.null,coupons_last.neq.${today}`).select("id");
    if (!claimed?.length) return 0;
  }

  const { data } = await db.from("coupons").select("*").eq("status", "valid").or(`valid_until.is.null,valid_until.gt.${now.toISOString()}`);
  const rows = (data || []) as Row[];
  const products = await couponProducts(now);
  let n = 0;
  for (const store of ["shopee", "mercadolivre", "amazon"]) {
    const body = couponsPost(store, rows.filter((r) => r.store === store), st?.ml_coupons_link, store === "mercadolivre" ? products : []);
    if (!body) continue;
    await db.from("campaigns").insert({
      title: `Cupons ${STORE_NAME[store]} ${today.slice(8, 10)}/${today.slice(5, 7)}`, body, kind: "cupom",
      send_at: new Date(now.getTime() + (5 + n * 15) * 60_000).toISOString(),
      status: st?.coupons_approve && !force ? "approved" : "draft", image_url: await themeImage(store),
    });
    n++;
  }
  return n;
}
