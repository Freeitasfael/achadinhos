import { brDate, brl, STORE, TZ } from "./ui";

export type Coupon = {
  id: string; store: string; code: string; description: string | null; discount: string | null;
  min_value: number | null; max_discount: number | null; link: string | null; valid_until: string | null;
  status: "untested" | "valid" | "invalid" | "expired"; tested_at: string | null; note: string | null;
};

/** Texto do post do cupom (vai como rascunho de campanha, para aprovar antes) */
export function couponPost(c: Coupon): string {
  const rule = [c.discount && `${c.discount} OFF`, c.min_value && `em compras acima de ${brl(c.min_value)}`, c.max_discount && `(limite de ${brl(c.max_discount)})`]
    .filter(Boolean).join(" ");
  const lines: (string | null | undefined | false)[] = [
    `🎟️ *Cupom ${STORE[c.store]}*`,
    "",
    rule && `${rule}:`,
    "```" + c.code + "```",
    c.description,
    "",
    c.tested_at && `✅ Testado às ${new Date(c.tested_at).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}`,
    c.valid_until && `⏳ Válido até ${brDate(c.valid_until, { day: "2-digit", month: "2-digit" })}`,
    c.link && `👉 ${c.link}`,
    "",
    "_Cupom tem limite de uso: pode esgotar rápido._",
  ];
  return lines.filter((l): l is string => typeof l === "string").join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
