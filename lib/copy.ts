import Anthropic from "@anthropic-ai/sdk";
import type { RawOffer } from "./db";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const STORE = { shopee: "Shopee", amazon: "Amazon", mercadolivre: "Mercado Livre" } as const;

/** Modelo da chamada com IA (pode trocar por COPY_MODEL no .env / Render) */
const COPY_MODEL = process.env.COPY_MODEL || "claude-haiku-5-5"; // o mais barato (escolha do dono)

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
  if (!lines.length || lines.length > 2 || t.length > 160 || lines.some((l) => l.length > 80)) return false;
  if (/r\$|\d+\s*%|https?:|www\.|imperd[ií]vel|corre+|[úu]ltimas unidades|frete|cupom/i.test(t)) return false;
  return true;
}

export const copyAiEnabled = () => process.env.COPY_AI === "on" && !!process.env.ANTHROPIC_API_KEY;

/** Post no formato antigo: 1ª linha "🔥 título" seguida de linha em branco */
export function isOldHeadline(text: string): boolean {
  const [l1, l2] = text.split("\n");
  return l1.startsWith("🔥 ") && (l2 ?? "").trim() === "";
}

/** Troca só a chamada (o bloco antes da 1ª linha em branco); preço, loja e link continuam iguais */
export function replaceHeadline(text: string, headline: string): string {
  const i = text.indexOf("\n\n");
  return i < 0 ? text : headline + text.slice(i);
}

/** Reescreve a chamada de um post antigo com a IA. null = não deu (fica como está) */
export async function refreshHeadline(text: string, title: string): Promise<string | null> {
  if (!isOldHeadline(text)) return null;
  const h = await aiHeadline({ title } as RawOffer);
  return h ? replaceHeadline(text, h) : null;
}

let client: Anthropic | null = null;

/** Até 2 tentativas: se a 1ª sair fora das regras, pede de novo */
async function aiHeadline(o: RawOffer): Promise<string | null> {
  return (await aiHeadlineOnce(o)) ?? (await aiHeadlineOnce(o));
}

async function aiHeadlineOnce(o: RawOffer): Promise<string | null> {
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
- exatamente 2 linhas curtas, tom leve, animado e direto, frase natural do jeito que uma pessoa falaria (tem que fazer sentido);
- linha 1: 1 emoji + o benefício ou a dor que o produto resolve (até 10 palavras);
- linha 2: o nome limpo do produto, com marca e modelo se tiver (até 8 palavras, sem o título gigante da loja);
- não cite preço, desconto, frete, cupom nem link; não invente características; sem "imperdível", "corre" ou exagero.
Exemplo:
🌬️ Calorão não tem vez com ventinho forte direto pra você!
Ventilador de Coluna WAP Flow Turbo 50 cm

Responda só com as 2 linhas.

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
