import { aiText, textReady } from "./ai";
import type { RawOffer } from "./db";
import { brl } from "./text";
import { couponLines } from "./product-coupon";

const STORE = { shopee: "Shopee", amazon: "Amazon", mercadolivre: "Mercado Livre" } as const;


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
    ...(o.coupon ? couponLines(o.coupon, o.couponPrice, o.price, o.listPrice) : []),
    "",
    `👉 ${link}`,
  ].join("\n");
}

/** Chamada em 2 linhas com uma linha em branco entre o benefício e o nome do produto */
export const spaced = (h: string) => h.split("\n").map((l) => l.trim()).filter(Boolean).join("\n\n");

/** Marcas famosas citadas na chamada que não estão no título (a IA "promoveu" um genérico) */
const BRANDS = ["la roche-posay", "la roche posay", "apple", "iphone", "samsung", "jbl", "nike", "adidas", "philips", "xiaomi", "sony", "lg", "motorola", "natura", "boticário", "boticario", "loreal", "l'oréal", "nivea", "dove", "vichy", "cerave", "eucerin", "mondial", "electrolux", "brastemp", "dell", "lenovo", "asus", "stanley", "tramontina"];
export function newBrand(headline: string, title: string): boolean {
  const h = headline.toLowerCase(), t = title.toLowerCase();
  return BRANDS.some((b) => new RegExp(`(^|[^a-z])${b.replace(/[-']/g, ".")}([^a-z]|$)`).test(h) && !t.includes(b.replace(/-/g, " ")) && !t.includes(b));
}

/** Regras da chamada: até 2 linhas, curta, sem preço, número de desconto, link ou exagero */
export function validHeadline(t: string): boolean {
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > 2 || t.length > 160 || lines.some((l) => l.length > 80)) return false;
  if (/r\$|\d+\s*%|https?:|www\.|imperd[ií]vel|corre+|[úu]ltimas unidades|frete|cupom/i.test(t)) return false;
  return true;
}

/** IA de texto ligada: COPY_AI=on e a chave do provedor escolhido (Claude, ChatGPT ou Gemini — Configurações → Integrações) */
export const copyAiEnabled = () => process.env.COPY_AI === "on" && textReady();

/** Post no formato antigo: 1ª linha "🔥 título" seguida de linha em branco */
export function isOldHeadline(text: string): boolean {
  const [l1, l2] = text.split("\n");
  // a chamada nova também pode começar com 🔥, mas depois dela vem o nome do produto, não o preço
  const l3 = text.split("\n")[2] ?? "";
  return l1.startsWith("🔥 ") && (l2 ?? "").trim() === "" && /^(De |Por )/.test(l3);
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

/** Até 2 tentativas: se a 1ª sair fora das regras, pede de novo */
async function aiHeadline(o: RawOffer): Promise<string | null> {
  return (await aiHeadlineOnce(o)) ?? (await aiHeadlineOnce(o));
}

async function aiHeadlineOnce(o: RawOffer): Promise<string | null> {
  if (!copyAiEnabled()) return null;
  try {
    const text = await aiText(`Você escreve posts de um grupo de ofertas no WhatsApp (Brasil). Escreva SÓ a chamada do post, em português do Brasil:
- exatamente 2 linhas curtas, tom leve, animado e direto, frase natural do jeito que uma pessoa falaria (tem que fazer sentido);
- linha 1: 1 emoji + o benefício ou a dor que o produto resolve (até 10 palavras);
- linha 2: o nome limpo do produto, com marca e modelo se tiver (até 8 palavras, sem o título gigante da loja);
- a marca é SÓ a que está escrita no título; nunca troque nem acrescente marca (produto parecido com um famoso não é o famoso);
- não cite preço, desconto, frete, cupom nem link; não invente características; sem "imperdível", "corre" ou exagero.
Exemplo:
🌬️ Calorão não tem vez com ventinho forte direto pra você!
Ventilador de Coluna WAP Flow Turbo 50 cm

Responda só com as 2 linhas.

Produto: ${o.title}`, 2000);
    return validHeadline(text) && !newBrand(text, o.title) ? spaced(text) : null;
  } catch {
    return null;
  }
}
