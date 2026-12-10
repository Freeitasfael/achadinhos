import type { RawOffer } from "./db";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const STORE = { shopee: "Shopee", amazon: "Amazon", mercadolivre: "Mercado Livre" } as const;

/** Texto do post. Usa IA (Claude) se houver chave; senão, template. */
export async function buildPost(o: RawOffer, link: string): Promise<string> {
  const off = o.listPrice ? Math.round((1 - o.price / o.listPrice) * 100) : 0;
  const template = [
    `🔥 ${o.title.slice(0, 90)}`,
    "",
    o.listPrice ? `De ~${brl(o.listPrice)}~ por *${brl(o.price)}*${off ? ` (-${off}%)` : ""}` : `Por *${brl(o.price)}*`,
    `🛒 ${STORE[o.marketplace]}${o.seller.isOfficial ? " • Loja oficial ✅" : ""}`,
    ...(o.freeShipping || o.full
      ? [`📦 ${[o.freeShipping && "Frete grátis", o.full && "Enviado pelo Full (chega rápido)"].filter(Boolean).join(" • ")}`]
      : []),
    "",
    `👉 ${link}`,
  ].join("\n");

  if (!process.env.ANTHROPIC_API_KEY) return template;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5",
        max_tokens: 300,
        messages: [{
          role: "user",
          content: `Reescreva este post de achadinho para grupo de WhatsApp: curto, chamativo, 1 linha de benefício do produto, emojis com moderação, formatação WhatsApp (*negrito*, ~riscado~). NÃO invente preço, desconto ou característica. Mantenha o link exatamente igual e a última linha de aviso. Responda só com o post.\n\n${template}`,
        }],
      }),
    });
    const j = await res.json();
    const text: string | undefined = j?.content?.[0]?.text;
    return text && text.includes(link) ? text.trim() : template;
  } catch { return template; }
}
