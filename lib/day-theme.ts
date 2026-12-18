/**
 * Tema do dia (pedido em 18/12/2026): postar menos aleatório e mais efetivo. Um dia pode ter uma categoria
 * em destaque (ex.: hoje tênis) que ocupa cerca de 40–50% dos posts, alternando com o resto.
 * Não muda quantos posts saem nem o horário: só QUAIS produtos ganham a vez (peso na nota, lib/ranking.ts)
 * e quais palavras parte das buscas que já acontecem usa (lib/season.ts).
 *
 * Configuração (settings.day_theme): plano da semana (domingo…sábado → categoria ou "auto") e troca só de hoje.
 * "Automático" (decisão do Rafael em 18/12/2026) = SEM tema: mistura todas as categorias, coleta normal.
 * O tema existe só quando ele escolhe uma categoria.
 */
import { db } from "./db";
import { fold } from "./text";
import { spDay } from "./achado";

/** Nomes amigáveis das categorias (products.category) */
export const THEME_LABELS: Record<string, string> = {
  calcados: "Calçados e tênis", moda_masculina: "Moda masculina", moda_feminina: "Moda feminina", acessorios: "Acessórios (bolsa, relógio, óculos)",
  games: "Games", tech: "Tecnologia", celulares: "Celulares e acessórios", informatica: "Informática", tv_audio: "TV e áudio",
  casa: "Casa", cozinha: "Cozinha", eletrodomesticos: "Eletrodomésticos", mercado: "Mercado", beleza: "Beleza",
  perfumaria: "Perfumes", saude: "Saúde", fitness: "Fitness", bebe: "Bebê", brinquedos: "Brinquedos", pet: "Pet",
  papelaria: "Papelaria e escola", automotivo: "Carro", ferramentas: "Ferramentas",
};
export const themeLabel = (cat: string) => THEME_LABELS[cat] ?? cat.replace(/_/g, " ");

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** "auto" = sem tema (mistura todas as categorias); qualquer outro valor = a categoria em destaque */
export type ThemeChoice = string;
export type DayThemeCfg = {
  /** 7 posições, 0 = domingo */
  week: ThemeChoice[];
  /** troca só de hoje (vale enquanto `day` for hoje) */
  today: { day: string; choice: ThemeChoice } | null;
};

/** "off" (sem tema) era uma opção antiga: hoje é o mesmo que automático */
const norm = (c: unknown): ThemeChoice => (typeof c === "string" && c && c !== "off" ? c : "auto");

export function parseCfg(raw: unknown): DayThemeCfg {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<DayThemeCfg>;
  const week = Array.from({ length: 7 }, (_, i) => norm(r.week?.[i]));
  const today = r.today && typeof r.today.day === "string" && typeof r.today.choice === "string"
    ? { day: r.today.day, choice: norm(r.today.choice) } : null;
  return { week, today };
}

/** Dia da semana de um dia AAAA-MM-DD (0 = domingo) */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** O que vale hoje: a troca de hoje, se houver; senão o plano da semana */
export function choiceFor(cfg: DayThemeCfg, day: string): ThemeChoice {
  if (cfg.today?.day === day) return cfg.today.choice;
  return cfg.week[weekdayOf(day)] || "auto";
}

/** Palavras de um termo de busca, sem acento ("Tênis" → "tenis") */
const wordsOf = (t: string) => fold(t).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * O produto é do tema? Pela categoria, ou pelo título COMEÇAR com uma das palavras-chave do tema
 * (ex.: tema calçados pega o "Tênis Nike" que veio da busca premium). Só o começo do título vale, senão
 * "controle" (games) pegava "Cortina de LED com controle remoto".
 */
export function inTheme(theme: string | null, item: { category?: string | null; title?: string | null }, keywords: string[] = []): boolean {
  if (!theme) return false;
  if (item.category === theme) return true;
  const words = wordsOf(item.title ?? "").filter((w) => w.length > 2);
  if (!words.length) return false;
  const t = new Set(words);
  return keywords.some((k) => { const w = wordsOf(k); return w.length > 0 && w[0] === words[0] && w.every((x) => t.has(x)); });
}

/* ── banco ─────────────────────────────────────────────────────────────── */

export async function loadCfg(): Promise<DayThemeCfg> {
  const { data } = await db.from("settings").select("day_theme").eq("id", 1).single();
  return parseCfg(data?.day_theme);
}

export async function saveCfg(cfg: DayThemeCfg) {
  const { error } = await db.from("settings").update({ day_theme: { week: cfg.week, today: cfg.today } }).eq("id", 1);
  if (error) throw new Error(error.message);
  cache = null;
}

/** Categoria que saiu da lista de palavras-chave (ou o antigo "off") vale como "auto" (não trava o plano nem o envio) */
export function validChoice(choice: ThemeChoice, cats: string[]): ThemeChoice {
  return cats.includes(choice) ? choice : "auto";
}

export type DayTheme = { cat: string | null; choice: ThemeChoice; keywords: string[] };

/** Tema de um dia pela configuração: "auto" = sem tema (cat null, sem palavras de tema na coleta) */
export function resolveTheme(cfg: DayThemeCfg, day: string, niches: Record<string, string[]>): DayTheme {
  const choice = validChoice(choiceFor(cfg, day), Object.keys(niches));
  return choice === "auto" ? { cat: null, choice, keywords: [] } : { cat: choice, choice, keywords: niches[choice] ?? [] };
}

/** Palavras do tema para a coleta (lib/season.ts mixedKeywords): no automático, nenhuma (coleta normal) */
export const themeSearchTerms = (t: DayTheme): [string, string][] => (t.cat ? t.keywords.map((k) => [t.cat!, k] as [string, string]) : []);

let cache: { at: number; day: string; v: DayTheme } | null = null;

/** Tema de hoje (guardado por 5 min). Nunca lança erro: sem banco, segue sem tema. */
export async function dayTheme(now = new Date()): Promise<DayTheme> {
  const day = spDay(now);
  if (cache && cache.day === day && Date.now() - cache.at < 5 * 60_000) return cache.v;
  let v: DayTheme = { cat: null, choice: "auto", keywords: [] };
  try {
    const [cfg, { data: s }] = await Promise.all([loadCfg(), db.from("settings").select("niche_keywords").eq("id", 1).single()]);
    v = resolveTheme(cfg, day, (s?.niche_keywords ?? {}) as Record<string, string[]>);
  } catch (e) {
    console.log(new Date().toISOString(), "[tema do dia]", (e as Error).message);
  }
  cache = { at: Date.now(), day, v };
  return v;
}

/** Esquece o tema guardado (o painel chama depois de salvar) */
export const clearThemeCache = () => { cache = null; };
