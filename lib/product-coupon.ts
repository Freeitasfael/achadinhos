import { brl } from "./text";

/**
 * Cupom aplicável lido na página do produto do ML (bloco "ui-vpp-coupons").
 * Formatos vistos (12/2026): "R$ 489 com Cupom por seguir a loja", "R$1.561,65 com Cupom",
 * "Compre R$499 e ganhe R$30 OFF", "10% OFF".
 */
export interface ProductCoupon { text: string; price?: number }

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

export function parseProductCoupon(raw: string | null | undefined, price: number): ProductCoupon | null {
  if (!raw) return null;
  const t = raw.replace(/\s+/g, " ");
  const follow = /seguir a loja/i.test(t) ? " — é só seguir a loja" : "";
  // preço final com o cupom: o maior valor com centavos, se houver ("R$ 1561" e "R$1.561,65")
  const withPrice = [...t.matchAll(/R\$\s?([\d.]+(?:,\d{1,2})?)\s*com Cupom/gi)].map((m) => num(m[1])).filter((n) => n > 0);
  if (withPrice.length) {
    const p = Math.max(...withPrice);
    if (p < price * 0.995 && p > price * 0.3) return { text: `🎟️ Com cupom na página: *${brl(p)}*${follow}`, price: p };
  }
  const off = t.match(/ganhe R\$\s?([\d.,]+)\s*OFF/i);
  const min = t.match(/Compre R\$\s?([\d.,]+)/i);
  if (off) {
    const v = num(off[1]), m = min ? num(min[1]) : 0;
    if (v > 0 && v < price) {
      const final = !m || price >= m ? price - v : undefined;
      return { text: `🎟️ Cupom na página: *${brl(v)} OFF*${m ? ` em compras acima de ${brl(m)}` : ""}${follow}`, price: final };
    }
  }
  const pct = t.match(/(\d{1,2})%\s*OFF/i);
  if (pct && Number(pct[1]) >= 3) {
    const m = min ? num(min[1]) : 0;
    // "Compre R$129 e ganhe 10% OFF" num produto de R$ 28: só vale juntando mais coisas, então não dá preço final
    const p = !m || price >= m ? Math.round(price * (1 - Number(pct[1]) / 100) * 100) / 100 : undefined;
    return { text: `🎟️ Cupom na página: *${pct[1]}% OFF*${m ? ` em compras acima de ${brl(m)}` : ""}${follow}`, price: p };
  }
  return null;
}

/** Linhas do cupom no post: preço com cupom, desconto total sobre o preço cheio e como aplicar */
export function couponLines(text: string, couponPrice: number | undefined | null, price: number, listPrice?: number | null): string[] {
  const base = listPrice && listPrice > price ? listPrice : price;
  const total = couponPrice ? Math.round((1 - couponPrice / base) * 100) : 0;
  const label = `(-${total}% ${base > price ? "do preço cheio" : "no total"})`;
  let line = text;
  if (couponPrice && total > 0) {
    line = /\*R\$[^*]+\*/.test(text) && /Com cupom/.test(text)
      ? text.replace(/(\*R\$[^*]+\*)/, `$1 ${label}`)                                  // "Com cupom na página: *R$ 126,90* (-60% …)"
      : text.replace(/( — é só seguir a loja)?$/, ` → *${brl(couponPrice)}* ${label}$1`);   // "R$ 30 OFF … → *R$ 519,99* (-40% …)"
  }
  return [
    line,
    "_Na página do produto, toque em *Aplicar* no cupom antes de comprar._",
  ];
}

/** Põe as linhas do cupom num post já pronto (antes da linha do link 👉); não repete se já tiver */
export function addCouponToPost(post: string, lines: string[]): string {
  if (post.includes("🎟️")) return post;
  return insertBeforeLink(post, lines);
}

/** Põe linhas num post já pronto, antes da linha do link 👉 (e da linha em branco que vem antes dela) */
export function insertBeforeLink(post: string, lines: string[]): string {
  const parts = post.split("\n");
  const i = parts.findIndex((l) => l.startsWith("👉"));
  if (i < 0) return [...parts, ...lines].join("\n");
  const at = i > 0 && parts[i - 1].trim() === "" ? i - 1 : i;
  parts.splice(at, 0, ...lines);
  return parts.join("\n");
}
