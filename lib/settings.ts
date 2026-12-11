import { db } from "./db";
import { fold } from "./text";
import { filterFrom, type OfferFilter } from "./offer-filter";

/** Palavras-chave por nicho: { "casa": ["air fryer", "panela"], ... } */
export type NicheKeywords = Record<string, string[]>;

export interface Settings {
  paused: boolean;
  minScore: number;
  nicheKeywords: NicheKeywords;
  /** % de comissão usada quando a loja não informa (Mercado Livre, Amazon) */
  defaultCommissionPct: number;
  /** filtro do usuário (tela Avaliadas), depois do antigolpe */
  filter: OfferFilter;
}

/** Intervalo mínimo entre posts de uma fila (proteção contra ban). Também garantido no banco (0003). */
export const MIN_INTERVAL_MIN = 3;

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
    defaultCommissionPct: Number(data?.default_commission_pct ?? 8) || 8,
    filter: filterFrom(data?.offer_filter, Number(data?.min_score ?? process.env.MIN_TRUST_SCORE ?? 70)),
  };
}

const norm = fold;

/** Nicho do produto pelo título: o primeiro nicho com uma palavra-chave cujas palavras aparecem todas no título */
export function nicheFor(title: string, nk: NicheKeywords): string | undefined {
  const t = norm(title);
  for (const [niche, kws] of Object.entries(nk)) {
    if (kws.some((k) => norm(k).split(/\s+/).filter(Boolean).every((w) => t.includes(w)))) return niche;
  }
  return undefined;
}

/**
 * Rodízio: cada coleta usa só `perRun` palavras-chave, as próximas da lista, alternando entre os nichos.
 * Assim a lista pode ser grande sem aumentar o número de buscas por coleta.
 * `round` é o número da coleta (ex.: meia-hora atual); a lista inteira é coberta a cada ceil(total/perRun) coletas.
 */
export function keywordsForRound(nk: NicheKeywords, round: number, perRun: number): [string, string][] {
  // intercala os nichos (casa1, moda1, tech1, casa2, ...) para cada coleta ter variedade
  const lists = Object.entries(nk).map(([n, ks]) => ks.map((k) => [n, k] as [string, string]));
  const flat: [string, string][] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) flat.push(l[i]);
  if (flat.length <= perRun) return flat;
  const start = ((round * perRun) % flat.length + flat.length) % flat.length;
  return Array.from({ length: perRun }, (_, i) => flat[(start + i) % flat.length]);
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
