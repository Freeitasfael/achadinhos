/**
 * IA de texto e de imagem com o provedor escolhido no painel (Configurações → Integrações):
 * texto: Claude (Anthropic), ChatGPT (OpenAI) ou Gemini (Google); imagem: OpenAI ou Gemini.
 * As chaves vêm de lib/keys.ts (painel, ou .env se o painel estiver vazio).
 */
import { redact } from "./text";
import Anthropic from "@anthropic-ai/sdk";
import { getKey } from "./keys";

export type TextProvider = "anthropic" | "openai" | "gemini";
export type ImageProvider = "openai" | "gemini";

export const TEXT_MODELS: Record<TextProvider, string[]> = {
  anthropic: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
  openai: ["gpt-5-mini", "gpt-5", "gpt-5-nano"],
  gemini: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"],
};
export const IMAGE_MODELS: Record<ImageProvider, string[]> = {
  openai: ["gpt-image-2", "gpt-image-1"],
  gemini: ["gemini-2.5-flash-image"],
};
export const PROVIDER_NAME: Record<TextProvider, string> = { anthropic: "Claude (Anthropic)", openai: "ChatGPT (OpenAI)", gemini: "Gemini (Google)" };
const KEY_OF: Record<TextProvider, "ANTHROPIC_API_KEY" | "OPENAI_API_KEY" | "GEMINI_API_KEY"> = {
  anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY",
};

/** Sem ir ao banco (process.env já recebe as chaves do painel): a IA de texto/imagem está pronta? */
export function textReady() {
  const p = (process.env.TEXT_PROVIDER || "anthropic") as TextProvider;
  return !!process.env[KEY_OF[p] ?? "ANTHROPIC_API_KEY"];
}
export function imageReady() {
  const p = (process.env.IMAGE_PROVIDER || "openai") as ImageProvider;
  return !!process.env[KEY_OF[p] ?? "OPENAI_API_KEY"];
}

export async function textConfig() {
  const provider = ((await getKey("TEXT_PROVIDER")) || "anthropic") as TextProvider;
  const model = (await getKey("TEXT_MODEL")) || process.env.COPY_MODEL || TEXT_MODELS[provider][0];
  return { provider, model, key: await getKey(KEY_OF[provider]) };
}
export async function imageConfig() {
  const provider = ((await getKey("IMAGE_PROVIDER")) || "openai") as ImageProvider;
  const model = (await getKey("IMAGE_MODEL")) || process.env.AI_IMAGE_MODEL || IMAGE_MODELS[provider][0];
  return { provider, model, key: await getKey(KEY_OF[provider]) };
}

/** Pede um texto à IA de texto escolhida. Lança erro se não houver chave ou a IA recusar. */
export async function aiText(prompt: string, maxTokens = 4000): Promise<string> {
  try { return await aiTextRaw(prompt, maxTokens); } catch (e) { throw new Error(redact((e as Error).message)); }
}
async function aiTextRaw(prompt: string, maxTokens: number): Promise<string> {
  const { provider, model, key } = await textConfig();
  if (!key) throw new Error(`falta a chave da ${PROVIDER_NAME[provider]} (Configurações → Integrações)`);
  if (provider === "anthropic") {
    const client = new Anthropic({ apiKey: key });
    const res = await client.messages.create({ model, max_tokens: maxTokens, output_config: { effort: "low" }, messages: [{ role: "user", content: prompt }] });
    if (res.stop_reason === "refusal") throw new Error("a IA recusou o pedido");
    return res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  }
  if (provider === "openai") {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], max_completion_tokens: maxTokens }),
      signal: AbortSignal.timeout(120_000),
    });
    const j = await r.json() as { choices?: { message?: { content?: string } }[]; error?: { message: string } };
    if (!r.ok || j.error) throw new Error(`OpenAI: ${j.error?.message ?? r.status}`);
    return (j.choices?.[0]?.message?.content ?? "").trim();
  }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens } }),
    signal: AbortSignal.timeout(120_000),
  });
  const j = await r.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message: string } };
  if (!r.ok || j.error) throw new Error(`Gemini: ${j.error?.message ?? r.status}`);
  return (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
}

export const AI_IMAGES_OFF = "a criação de fotos com IA está desligada (Configurações → Integrações → Imagens)";

/**
 * Gera uma imagem quadrada (JPEG/PNG) a partir do texto. Com `source`, edita a foto (mantém o produto).
 * Devolve os bytes e o tipo.
 */
export async function aiImage(prompt: string, source?: { bytes: ArrayBuffer; type: string }): Promise<{ bytes: Buffer; type: string }> {
  try { return await aiImageRaw(prompt, source); } catch (e) { throw new Error(redact((e as Error).message)); }
}
async function aiImageRaw(prompt: string, source?: { bytes: ArrayBuffer; type: string }): Promise<{ bytes: Buffer; type: string }> {
  // trava única: toda imagem paga (posts, campanhas e cupons) passa por aqui e só sai com o botão ligado no painel
  if ((await getKey("AI_IMAGES")) !== "on") throw new Error(AI_IMAGES_OFF);
  const { provider, model, key } = await imageConfig();
  if (!key) throw new Error(`falta a chave de imagem da ${provider === "openai" ? "OpenAI" : "Gemini"} (Configurações → Integrações)`);
  if (provider === "openai") {
    let r: Response;
    if (source) {
      const form = new FormData();
      form.append("model", model);
      form.append("image[]", new Blob([source.bytes], { type: source.type }), "produto.jpg");
      form.append("size", "1024x1024"); form.append("quality", "low"); form.append("output_format", "jpeg");
      form.append("prompt", prompt);
      r = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(150_000) });
    } else {
      r = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, prompt, size: "1024x1024", quality: "low", output_format: "jpeg" }), signal: AbortSignal.timeout(150_000),
      });
    }
    const j = await r.json() as { data?: { b64_json: string }[]; error?: { message: string } };
    if (j.error || !j.data?.[0]?.b64_json) throw new Error(`OpenAI imagem: ${j.error?.message || "sem imagem na resposta"}`);
    return { bytes: Buffer.from(j.data[0].b64_json, "base64"), type: "image/jpeg" };
  }
  const parts: unknown[] = [{ text: prompt }];
  if (source) parts.push({ inlineData: { mimeType: source.type, data: Buffer.from(source.bytes).toString("base64") } });
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } } }),
    signal: AbortSignal.timeout(150_000),
  });
  const j = await r.json() as { candidates?: { content?: { parts?: { inlineData?: { mimeType: string; data: string } }[] } }[]; error?: { message: string } };
  const img = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!r.ok || j.error || !img) throw new Error(`Gemini imagem: ${j.error?.message || "sem imagem na resposta"}`);
  return { bytes: Buffer.from(img.data, "base64"), type: img.mimeType };
}

/** Tira o JSON de dentro da resposta da IA (às vezes vem com ```json … ```) */
export function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1];
  const raw = fenced ?? text.slice(Math.min(...["[", "{"].map((c) => text.indexOf(c)).filter((i) => i >= 0)));
  return JSON.parse(raw.trim());
}
