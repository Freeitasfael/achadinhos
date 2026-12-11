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
  const follow = /seguir a loja/i.test(t) ? " (é só seguir a loja)" : "";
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
    const p = Math.round(price * (1 - Number(pct[1]) / 100) * 100) / 100;
    return { text: `🎟️ Cupom na página: *${pct[1]}% OFF*${follow}`, price: p };
  }
  return null;
}
