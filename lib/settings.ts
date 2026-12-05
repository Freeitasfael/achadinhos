import { db } from "./db";

/** Palavras-chave por nicho: { "casa": ["air fryer", "panela"], ... } */
export type NicheKeywords = Record<string, string[]>;

export interface Settings {
  paused: boolean;
  minScore: number;
  nicheKeywords: NicheKeywords;
}

/** Intervalo mínimo entre posts de uma fila (proteção contra ban). Também garantido no banco (0003). */
export const MIN_INTERVAL_MIN = 5;

/** Fallback do .env (KEYWORDS sem nicho) para quando a migration 0003 ainda não rodou */
function envKeywords(): NicheKeywords {
  const kws = (process.env.KEYWORDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return kws.length ? { geral: kws } : {};
}

export async function getSettings(): Promise<Settings> {
  const { data } = await db.from("settings").select("*").eq("id", 1).single();
  const nk = data?.niche_keywords as NicheKeywords | undefined;
  return {
    paused: !!data?.paused,
    minScore: Number(data?.min_score ?? process.env.MIN_TRUST_SCORE ?? 70),
    nicheKeywords: nk && Object.keys(nk).length ? nk : envKeywords(),
  };
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Nicho do produto pelo título: o primeiro nicho com uma palavra-chave cujas palavras aparecem todas no título */
export function nicheFor(title: string, nk: NicheKeywords): string | undefined {
  const t = norm(title);
  for (const [niche, kws] of Object.entries(nk)) {
    if (kws.some((k) => norm(k).split(/\s+/).filter(Boolean).every((w) => t.includes(w)))) return niche;
  }
  return undefined;
}

/** "casa: air fryer, panela\ntech: fone" ⇄ { casa: [...], tech: [...] } */
export function parseNicheText(text: string): NicheKeywords {
  const out: NicheKeywords = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i < 1) continue;
    const niche = line.slice(0, i).trim().toLowerCase();
    const kws = line.slice(i + 1).split(",").map((s) => s.trim()).filter(Boolean);
    if (niche && kws.length) out[niche] = [...new Set([...(out[niche] || []), ...kws])];
  }
  return out;
}

export function nicheText(nk: NicheKeywords): string {
  return Object.entries(nk).map(([n, k]) => `${n}: ${k.join(", ")}`).join("\n");
}
