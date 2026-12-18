/**
 * Tema do dia (pedido em 18/12/2026): postar menos aleatório e mais efetivo. Cada dia tem uma categoria
 * em destaque (ex.: hoje tênis) que ocupa cerca de 40–50% dos posts, alternando com o resto.
 * Não muda quantos posts saem nem o horário: só QUAIS produtos ganham a vez (peso na nota, lib/ranking.ts)
 * e quais palavras parte das buscas que já acontecem usa (lib/season.ts).
 *
 * Configuração (settings.day_theme): plano da semana (domingo…sábado → categoria, "auto" ou "off"),
 * troca só de hoje e o histórico do que foi tema em cada dia (para o automático não repetir).
 */
import { db, fetchAll } from "./db";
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

/** "auto" = o sistema escolhe; "off" = sem tema; qualquer outro valor = a categoria */
export type ThemeChoice = string;
export type DayThemeCfg = {
  /** 7 posições, 0 = domingo */
  week: ThemeChoice[];
  /** troca só de hoje (vale enquanto `day` for hoje) */
  today: { day: string; choice: ThemeChoice } | null;
  /** dia (AAAA-MM-DD) → categoria que foi tema */
  history: Record<string, string>;
};

/** Quantos dias de histórico o automático evita repetir (1 = só ontem; 2 = ontem e anteontem) */
export const AUTO_AVOID_DAYS = 2;
/** Estoque na fila a partir do qual a categoria conta como "cheia" na escolha automática */
export const AUTO_STOCK_FULL = 10;
/** Parte da nota automática que não depende do estoque (0,75 = fila vazia tira no máximo 25%) */
export const AUTO_STOCK_MIN = 0.75;
/** Dias de histórico guardados */
const HISTORY_DAYS = 14;

export function parseCfg(raw: unknown): DayThemeCfg {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<DayThemeCfg>;
  const week = Array.from({ length: 7 }, (_, i) => (typeof r.week?.[i] === "string" && r.week[i]) || "auto");
  const today = r.today && typeof r.today.day === "string" && typeof r.today.choice === "string" ? r.today : null;
  const history = r.history && typeof r.history === "object" ? { ...r.history } : {};
  return { week, today, history };
}

/** Dia da semana de um dia AAAA-MM-DD (0 = domingo) */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
/** Dia anterior (AAAA-MM-DD) */
export function dayBefore(day: string, n = 1): string {
  const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** O que vale hoje: a troca de hoje, se houver; senão o plano da semana */
export function choiceFor(cfg: DayThemeCfg, day: string): ThemeChoice {
  if (cfg.today?.day === day) return cfg.today.choice;
  return cfg.week[weekdayOf(day)] || "auto";
}

export type Candidate = { cat: string; weight: number; stock: number };
/**
 * Escolha automática: a categoria com melhor histórico de clique (peso da rotina de desempenho)
 * e estoque na fila, sem repetir o tema dos últimos dias. Categoria sem nenhum clique (peso 0,5 ou menos) fica de fora.
 */
export function autoPick(cands: Candidate[], avoid: string[]): string | null {
  let best: string | null = null, bestScore = 0;
  for (const c of cands) {
    if (avoid.includes(c.cat) || c.weight <= 0.5) continue;
    // o clique decide; o estoque só desempata (a coleta do tema enche a fila durante a madrugada)
    const s = c.weight * (AUTO_STOCK_MIN + (1 - AUTO_STOCK_MIN) * Math.min(c.stock, AUTO_STOCK_FULL) / AUTO_STOCK_FULL);
    if (s > bestScore) { best = c.cat; bestScore = s; }
  }
  return best;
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
  const keep = dayBefore(spDay(new Date()), HISTORY_DAYS);
  const history = Object.fromEntries(Object.entries(cfg.history).filter(([d]) => d >= keep));
  const { error } = await db.from("settings").update({ day_theme: { ...cfg, history } }).eq("id", 1);
  if (error) throw new Error(error.message);
  cache = null;
}

/**
 * Grava só o tema de um dia no histórico, relendo a configuração logo antes:
 * não apaga uma troca feita no painel enquanto o automático fazia a escolha.
 */
export async function saveHistory(day: string, cat: string) {
  const cfg = await loadCfg();
  if (cfg.history[day] === cat) return;
  await saveCfg({ ...cfg, history: { ...cfg.history, [day]: cat } });
}

/** Categoria que saiu da lista de palavras-chave vale como "auto" (não trava o plano nem o envio) */
export function validChoice(choice: ThemeChoice, cats: string[]): ThemeChoice {
  return choice === "auto" || choice === "off" || cats.includes(choice) ? choice : "auto";
}

/** Candidatas da escolha automática: categorias com palavras-chave de coleta, com peso de clique e estoque na fila */
async function candidates(niches: Record<string, string[]>): Promise<Candidate[]> {
  const { data: w } = await db.from("perf_weights").select("key, weight").eq("dim", "category");
  const weight = new Map((w || []).map((r) => [r.key as string, Number(r.weight)]));
  type Q = { offers: { products: { category: string | null; title: string } | null } | null };
  const rows = await fetchAll<Q>(() => db.from("queue_items").select("offers(products(category, title))").order("id"));
  return Object.keys(niches).map((cat) => ({
    cat, weight: weight.get(cat) ?? 1,
    stock: rows.filter((r) => inTheme(cat, r.offers?.products ?? {}, niches[cat])).length,
  }));
}

export type DayTheme = { cat: string | null; choice: ThemeChoice; keywords: string[] };
let cache: { at: number; day: string; v: DayTheme } | null = null;

/**
 * Tema de hoje (guardado por 5 min). No automático a escolha acontece 1 vez no dia e fica no histórico,
 * para não mudar ao longo do dia. Nunca lança erro: sem banco, segue sem tema.
 */
export async function dayTheme(now = new Date()): Promise<DayTheme> {
  const day = spDay(now);
  if (cache && cache.day === day && Date.now() - cache.at < 5 * 60_000) return cache.v;
  let v: DayTheme = { cat: null, choice: "off", keywords: [] };
  try {
    const [cfg, { data: s }] = await Promise.all([loadCfg(), db.from("settings").select("niche_keywords").eq("id", 1).single()]);
    const niches = (s?.niche_keywords ?? {}) as Record<string, string[]>;
    const choice = validChoice(choiceFor(cfg, day), Object.keys(niches));
    let cat: string | null = null;
    if (choice === "auto") {
      cat = cfg.history[day] ?? null;
      if (!cat) {
        const avoid = Array.from({ length: AUTO_AVOID_DAYS }, (_, i) => cfg.history[dayBefore(day, i + 1)]).filter(Boolean);
        cat = autoPick(await candidates(niches), avoid);
      }
    } else if (choice !== "off") cat = choice;
    if (cat && cfg.history[day] !== cat) await saveHistory(day, cat);
    v = { cat, choice, keywords: cat ? niches[cat] ?? [] : [] };
  } catch (e) {
    console.log(new Date().toISOString(), "[tema do dia]", (e as Error).message);
  }
  cache = { at: Date.now(), day, v };
  return v;
}

/** Esquece o tema guardado (o painel chama depois de salvar) */
export const clearThemeCache = () => { cache = null; };
