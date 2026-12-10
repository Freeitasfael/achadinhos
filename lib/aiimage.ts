import { db } from "./db";

/**
 * Foto do post feita pela IA (OpenAI, gpt-image-2, qualidade "low" = a mais barata; aprovada nas amostras).
 * Mantém o produto igual à foto da loja e troca só o fundo/cenário por categoria.
 * Liga com AI_IMAGES=on + OPENAI_API_KEY. Qualquer falha → o envio usa a foto original.
 */
export const aiImagesEnabled = () => process.env.AI_IMAGES === "on" && !!process.env.OPENAI_API_KEY;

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
  const form = new FormData();
  form.append("model", process.env.AI_IMAGE_MODEL || "gpt-image-2");
  form.append("image[]", new Blob([await src.arrayBuffer()], { type: src.headers.get("content-type") || "image/jpeg" }), "produto.jpg");
  form.append("size", "1024x1024");
  form.append("quality", "low");
  form.append("output_format", "jpeg");
  form.append("prompt", prompt(title, category));
  const res = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(120_000),
  });
  const j = await res.json() as { data?: { b64_json: string }[]; error?: { message: string } };
  if (j.error || !j.data?.[0]?.b64_json) throw new Error(j.error?.message || "sem imagem na resposta");
  const path = `${offerId}.jpg`;
  const up = await db.storage.from("posts").upload(path, Buffer.from(j.data[0].b64_json, "base64"), { contentType: "image/jpeg", upsert: true });
  if (up.error) throw new Error(`upload: ${up.error.message}`);
  return db.storage.from("posts").getPublicUrl(path).data.publicUrl;
}
