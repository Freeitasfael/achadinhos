/**
 * Cupons nos posts dos concorrentes (Radar, pedido em 12/12/2026). Três tipos:
 *  - codigo:  "Cupom: MELIGARANTE35" (o cliente cola no carrinho; o código não é de afiliado, pode repetir)
 *  - ativar:  "ATIVE O CUPOM 20% OFF" + link de resgate da Shopee (o link deles NUNCA vai para o nosso post: vira o nosso)
 *  - anuncio: "Cupom R$ 4,51 OFF — aplique o cupom no anúncio" (está na página do produto)
 */
import { brl } from "./text";

export type RadarCoupon = { kind: "codigo" | "ativar" | "anuncio"; code?: string; discount?: string; voucherUrl?: string; priceWithCoupon?: number;
  /** nosso link de resgate (gerado no Render a partir do deles) */ ourVoucher?: string };

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const NOT_CODE = /^(ATIVE|ATIVAR|RESGATE|RESGATAR|SHOPEE|DESCONTO|APLIQUE|CUPOM|CUPONS|AQUI|LINK|FRETE|GRATIS|OFERTA|OFERTAS|PRODUTO|MERCADO|LIVRE|AMAZON|HOJE|AGORA)$/;
const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

export function parseRadarCoupon(text: string): RadarCoupon | null {
  const t = text.replace(/[*_~`]/g, "");
  const pc = t.match(/R\$\s*([\d.]+(?:,\d{1,2})?)\s*c\/?\s*cupom/i);
  const priceWithCoupon = pc ? num(pc[1]) : undefined;
  const disc = t.match(/(R\$\s*[\d.]+(?:,\d{1,2})?|\d{1,2}\s*%)\s*OFF/i)?.[0].replace(/\s+/g, " ").replace(/R\$ ?/, "R$ ");
  // link de resgate: link numa linha que fala de cupom/resgate (não a do produto)
  const voucherUrl = t.split("\n").filter((l) => /resgat|cupom|cupons/i.test(l) && !/link (do )?produto/i.test(l))
    .flatMap((l) => l.match(URL_RE) || []).map((u) => u.replace(/[.,;:!?]+$/, "")).find((u) => /shopee\.com\.br|shp\.ee/i.test(u));
  // código: palavra em MAIÚSCULAS logo depois de "cupom"
  for (const m of t.matchAll(/cupom\s*(?:de desconto)?\s*[:\-–]?\s*([A-Z][A-Z0-9]{4,19})\b/gi)) {
    const code = m[1];
    if (code !== code.toUpperCase() || NOT_CODE.test(code)) continue;
    return { kind: "codigo", code, discount: disc, priceWithCoupon };
  }
  if (/aplique o cupom no an[uú]ncio|cupom (no|na p[aá]gina do) an[uú]ncio/i.test(t)) return { kind: "anuncio", discount: disc, priceWithCoupon };
  if (voucherUrl && /ative|resgat|saiu cupom|cupons? do dia/i.test(t)) return { kind: "ativar", discount: disc, voucherUrl, priceWithCoupon };
  return null;
}

/** Linhas do cupom para o NOSSO post (ourVoucher = nosso link de resgate da Shopee) */
export function radarCouponLines(c: RadarCoupon, ourPrice: number, ourVoucher?: string | null): string[] {
  const p = c.priceWithCoupon && c.priceWithCoupon < ourPrice && c.priceWithCoupon > ourPrice * 0.5 ? ` → *${brl(c.priceWithCoupon)}* com o cupom` : "";
  if (c.kind === "codigo") return [`🎟️ Cupom: *${c.code}*${c.discount ? ` (${c.discount} OFF)`.replace(" OFF OFF", " OFF") : ""}${p}`, "_Copie o código e cole no carrinho, na hora de pagar._"];
  if (c.kind === "anuncio") return [`🎟️ Cupom ${c.discount ? `de *${c.discount.replace(/\s*OFF$/i, "")} OFF* ` : ""}no anúncio${p}`, "_Na página do produto, toque em *Aplicar* no cupom antes de comprar._"];
  if (!ourVoucher) return [];
  return [`🎟️ Cupom ${c.discount ? `de *${c.discount.replace(/\s*OFF$/i, "")} OFF* ` : ""}para resgatar${p}`, `Resgate antes de comprar 👉 ${ourVoucher}`];
}
