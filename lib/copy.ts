import Anthropic from "@anthropic-ai/sdk";
import type { RawOffer } from "./db";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const STORE = { shopee: "Shopee", amazon: "Amazon", mercadolivre: "Mercado Livre" } as const;

/** Modelo da chamada com IA (pode trocar por COPY_MODEL no .env / Render) */
const COPY_MODEL = process.env.COPY_MODEL || "claude-opus-5-5";

/**
 * Texto do post. Preço, loja, frete e link são SEMPRE do template (a IA não mexe neles).
 * Com COPY_AI=on e chave da Anthropic, a IA escreve só a chamada (até 2 linhas); se falhar
 * ou sair fora das regras, fica o título do produto.
 */
export async function buildPost(o: RawOffer, link: string): Promise<string> {
  const headline = (await aiHeadline(o)) ?? `🔥 ${o.title.slice(0, 90)}`;
  const off = o.listPrice ? Math.round((1 - o.price / o.listPrice) * 100) : 0;
  return [
    headline,
    "",
    o.listPrice ? `De ~${brl(o.listPrice)}~ por *${brl(o.price)}*${off ? ` (-${off}%)` : ""}` : `Por *${brl(o.price)}*`,
    `🛒 ${STORE[o.marketplace]}${o.seller.isOfficial ? " • Loja oficial ✅" : ""}`,
    ...(o.freeShipping || o.full
      ? [`📦 ${[o.freeShipping && "Frete grátis", o.full && "Enviado pelo Full (chega rápido)"].filter(Boolean).join(" • ")}`]
      : []),
    "",
    `👉 ${link}`,
  ].join("\n");
}

/** Regras da chamada: até 2 linhas, curta, sem preço, número de desconto, link ou exagero */
export function validHeadline(t: string): boolean {
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > 2 || t.length > 160) return false;
  if (/r\$|\d+\s*%|https?:|www\.|imperd[ií]vel|corre+|[úu]ltimas unidades|frete|cupom/i.test(t)) return false;
  return true;
}

let client: Anthropic | null = null;

async function aiHeadline(o: RawOffer): Promise<string | null> {
  if (process.env.COPY_AI !== "on" || !process.env.ANTHROPIC_API_KEY) return null;
  client ??= new Anthropic();
  try {
    const res = await client.messages.create({
      model: COPY_MODEL,
      max_tokens: 2000,
      output_config: { effort: "low" },
      messages: [{
        role: "user",
        content: `Você escreve posts de um grupo de ofertas no WhatsApp (Brasil). Escreva SÓ a chamada do post, em português do Brasil:
- no máximo 2 linhas curtas, tom leve e direto, 1 emoji no início;
- destaque o benefício ou a dor que o produto resolve, depois o nome limpo do produto (sem o título gigante da loja);
- não cite preço, desconto, frete, cupom nem link; não invente características; sem "imperdível", "corre" ou exagero.
Responda só com a chamada.

Produto: ${o.title}`,
      }],
    });
    if (res.stop_reason === "refusal") return null;
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
    return validHeadline(text) ? text : null;
  } catch {
    return null;
  }
}
