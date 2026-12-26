import { aiImage, imageReady } from "./ai";
import { db } from "./db";
import { spDay } from "./achado";

/**
 * Foto do post feita pela IA (OpenAI, gpt-image-2, qualidade "low" = a mais barata; aprovada nas amostras).
 * Feita na hora do envio, só para o produto que vai sair (worker/index.ts aiPhotoForSend).
 * Mantém o produto igual à foto da loja e troca só o fundo/cenário por categoria.
 * Liga com AI_IMAGES=on + OPENAI_API_KEY. Qualquer falha → o envio usa a foto original.
 */
/** Botão do painel (Configurações → Integrações → Imagens). Desligado é o padrão: só a foto da loja, sem gasto. */
export const aiImagesOn = () => process.env.AI_IMAGES === "on";
/** Foto com IA ligada: AI_IMAGES=on e a chave do provedor de imagem escolhido (OpenAI ou Gemini) */
export const aiImagesEnabled = () => aiImagesOn() && imageReady();

/** A foto guardada foi feita pela IA? (raiz da pasta "posts"; a do radar fica em posts/radar e não custa nada) */
export const isAiPhoto = (url?: string | null) => !!url && /\/posts\/[^/?]+\.jpg(\?|$)/.test(url);
/** Foto do post: com a IA desligada, uma foto de IA já pronta também dá lugar à da loja */
export function postPhoto(saved: string | null | undefined, store: string | null, on = aiImagesOn()): string | null {
  return (saved && (on || !isAiPhoto(saved)) ? saved : store) || saved || null;
}

/*
 * Economia (pedido em 18/12/2026, a conta da OpenAI estava alta): antes o robô preparava fotos para os ~30
 * primeiros da fila, e metade nunca saía. Agora a foto é feita só na hora do envio, só para o produto
 * escolhido, só quando o post rende mais, e com um teto por dia. Fora disso vai a foto da loja.
 */

/** Teto padrão de fotos com IA por dia (horário de São Paulo) */
export const AI_DAILY_MAX_DEFAULT = 30;

/** Teto do dia (Configurações → Integrações, AI_IMAGES_DAILY_MAX); em branco ou inválido = padrão; 0 = nenhuma */
export function dailyMax(raw = process.env.AI_IMAGES_DAILY_MAX): number {
  const n = Number(String(raw ?? "").trim());
  return raw != null && String(raw).trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : AI_DAILY_MAX_DEFAULT;
}

export type PhotoCtx = { peak: boolean; theme: boolean; strong: boolean; achado: boolean };
/** Por que este post merece foto com IA (ou null = vai com a foto da loja): só onde rende */
export function aiPhotoReason(c: PhotoCtx): string | null {
  if (c.achado) return "achado do dia";
  if (c.theme) return "tema do dia";
  if (c.strong) return "oferta forte";
  if (c.peak) return "horário de pico";
  return null;
}

/** Começo do dia de hoje em São Paulo (sem horário de verão: UTC-3) */
export const spDayStart = (now = new Date()) => new Date(`${spDay(now)}T00:00:00-03:00`);

/** Fotos feitas hoje: arquivos da raiz da pasta "posts" (só a foto IA do post fica na raiz; pastas não têm id) */
export function countToday(files: { id?: string | null; created_at?: string | null }[], now = new Date()): number {
  const start = spDayStart(now).getTime();
  return files.filter((f) => f.id && f.created_at && Date.parse(f.created_at) >= start).length;
}

/** Quantas fotos com IA foram feitas hoje (para o teto e para o painel) */
export async function aiImagesToday(now = new Date()): Promise<number> {
  const { data, error } = await db.storage.from("posts").list("", { limit: 1000, sortBy: { column: "created_at", order: "desc" } });
  if (error) throw new Error(`fotos de hoje: ${error.message}`);
  return countToday(data || [], now);
}

const SCENES: Record<string, string> = {
  cozinha: "on a clean, bright modern kitchen countertop with soft daylight",
  eletrodomesticos: "in a bright modern Brazilian home, natural daylight, clean catalog look",
  casa: "in a cozy, well-lit living room, natural daylight, neutral tones",
  perfumaria: "on a marble surface with soft warm light, elegant minimal backdrop",
  beleza: "on a soft pastel vanity table with gentle diffused light, beauty catalog look",
  celulares: "on a minimal desk with soft gradient light, modern tech advertising look",
  tech: "on a minimal desk with soft gradient light, modern tech advertising look",
  informatica: "on a tidy modern work desk with soft daylight",
  tv_audio: "in a modern living room setup with soft ambient light",
  games: "on a gaming desk with subtle RGB ambient light, shallow depth of field",
  calcados: "on a light concrete floor with soft natural shadows, urban lifestyle look",
  moda_feminina: "on a clean light backdrop with soft natural light, fashion catalog look",
  moda_masculina: "on a clean neutral backdrop with soft natural light, fashion catalog look",
  acessorios: "on a clean light surface with soft shadows, accessory catalog look",
  ferramentas: "on a clean wooden workbench with soft daylight",
  automotivo: "inside or next to a clean modern car, natural daylight",
  bebe: "in a soft, bright baby room with pastel tones",
  brinquedos: "on a colorful, bright kids playroom floor, cheerful light",
  pet: "in a bright cozy home corner, pet-friendly setting",
  fitness: "in a bright home gym corner with natural light",
  papelaria: "on a tidy bright study desk with soft daylight",
  mercado: "on a clean kitchen pantry shelf or counter, bright daylight",
  natal: "in a cozy Christmas setting with warm lights softly blurred in the background",
  dia_a_dia: "on a clean bright surface in a real home, natural daylight",
};

function prompt(title: string, category?: string | null) {
  const scene = SCENES[category || ""] ?? "on a clean bright surface in a real home, natural daylight";
  return `Product photo for an online deals group. Keep the product EXACTLY as in the input image: same shape, colors, proportions, logos, labels, number of items and details. Do not redesign, add or remove parts.
Remove any text, banners, badges, watermarks, price tags or graphics around the product. Place the product ${scene}; if that setting does not fit this product, use a natural setting where this product is normally used.
Realistic photography, product sharp and centered, filling about 70% of the frame. No text, no extra logos, no people.
Product: ${title}`;
}

/** Gera a foto, guarda na pasta pública "posts" e devolve o link (ou null se falhar) */
export async function makePostImage(offerId: string, imageUrl: string, title: string, category?: string | null): Promise<string | null> {
  const src = await fetch(imageUrl, { signal: AbortSignal.timeout(20_000) });
  if (!src.ok) throw new Error(`foto da loja: HTTP ${src.status}`);
  const img = await aiImage(prompt(title, category), { bytes: await src.arrayBuffer(), type: src.headers.get("content-type") || "image/jpeg" });
  const path = `${offerId}.jpg`;
  const up = await db.storage.from("posts").upload(path, img.bytes, { contentType: img.type, upsert: true });
  if (up.error) throw new Error(`upload: ${up.error.message}`);
  return db.storage.from("posts").getPublicUrl(path).data.publicUrl;
}
