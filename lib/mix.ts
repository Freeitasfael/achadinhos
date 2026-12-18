/**
 * Mistura dos posts: em vez de mandar sempre o mais antigo da fila, escolhe entre os primeiros
 * o que for diferente dos últimos enviados (outra categoria e outro tipo de produto).
 * Ex.: entraram 5 aspiradores seguidos → saem espalhados no meio de outros produtos.
 */
import { fold } from "./text";
export interface MixItem { id: string; title: string; category?: string | null; marketplace?: string | null; price?: number | null }

/** Quantos itens do começo da fila entram na escolha (o resto espera a vez) */
export const MIX_WINDOW = 30;
/** Não repetir a categoria dos últimos N posts */
export const SAME_CATEGORY_GAP = 2;
/** Não mandar produto parecido com os últimos N posts */
export const SIMILAR_GAP = 6;

const words = (t: string) => new Set(
  fold(t).split(/[^a-z0-9]+/).filter((w) => w.length > 2),
);

/** títulos parecidos: metade ou mais das palavras em comum ("Aspirador Vertical Mondial" × "Aspirador De Pó Vertical Wap") */
export function similar(a: string, b: string, min = 0.5): boolean {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return false;
  let common = 0; for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size) >= min;
}

/**
 * Tema do dia (lib/day-theme.ts): os produtos do tema podem sair sem respeitar a categoria/tipo dos últimos posts
 * (senão nunca passariam de 1 a cada 3), mas nunca dois do tema seguidos: alterna tema / outro.
 * Entre eles só barra o quase igual (80% das palavras em comum), não o "parecido" (Tênis Masculino Nike × Tênis Masculino Adidas).
 */
export const THEME_SIMILAR = 0.8;

/** mesmo "tipo" de produto: primeira palavra relevante igual (aspirador, fone, tenis...) */
function headWord(t: string): string { return [...words(t)][0] ?? ""; }

/**
 * Escolhe o próximo item. `queue` em ordem de chegada; `recent` = últimos enviados, do mais novo ao mais velho.
 * Prioridade: 1) categoria e tipo diferentes e nada parecido; 2) só nada parecido; 3) o mais antigo.
 */
export function pickNext<T extends MixItem>(queue: T[], recent: MixItem[], weight?: (q: T) => number, rng = Math.random,
  isTheme?: (q: MixItem) => boolean): T | undefined {
  const pool = queue.slice(0, MIX_WINDOW);
  if (!pool.length) return undefined;
  const lastCats = recent.slice(0, SAME_CATEGORY_GAP).map((r) => r.category).filter(Boolean);
  const lastHeads = recent.slice(0, SAME_CATEGORY_GAP).map((r) => headWord(r.title));
  const near = recent.slice(0, SIMILAR_GAP);
  const notSimilar = (q: T) => !near.some((r) => similar(r.title, q.title)) && !lastHeads.includes(headWord(q.title));
  // tema do dia: só se o último post não foi do tema, e nada quase igual aos últimos
  const prevTheme = !!isTheme && !!recent[0] && isTheme(recent[0]);
  const theme = (q: T) => !!isTheme?.(q);
  const themeOk = (q: T) => !prevTheme && !near.some((r) => similar(r.title, q.title, THEME_SIMILAR));
  const tiers = [
    pool.filter((q) => theme(q) ? themeOk(q) : notSimilar(q) && !(q.category && lastCats.includes(q.category))),
    pool.filter((q) => theme(q) ? themeOk(q) : notSimilar(q)),
    // ainda sem dois do tema seguidos e sem produto parecido (só aceita o mesmo tipo de produto)
    pool.filter((q) => !(theme(q) && prevTheme) && !near.some((r) => similar(r.title, q.title))),
    pool,
  ];
  const tier = tiers.find((t) => t.length)!;
  return weight ? weightedPick(tier.slice(0, PICK_AMONG), weight, rng) : tier[0];
}

/**
 * Janela de escolha com cota do tema do dia: no máximo metade dela com produtos do tema, o resto com os outros
 * (pela ordem da nota). Se faltar dos outros, completa com o que houver. Fixados (pin) sempre entram.
 * Sem isso, com o tema ×5 na nota, a janela inteira virava tema e saíam dois do tema seguidos.
 */
export function themedWindow<T extends { theme?: boolean; pin?: number | null }>(ranked: T[], size = MIX_WINDOW): T[] {
  const maxTheme = Math.floor(size / 2);
  const keep = new Set<T>();
  let nTheme = 0;
  for (const r of ranked) {
    if (keep.size >= size) break;
    if (r.pin != null || !r.theme) keep.add(r);
    else if (nTheme < maxTheme) { keep.add(r); nTheme++; }
  }
  for (const r of ranked) { if (keep.size >= size) break; keep.add(r); }
  return ranked.filter((r) => keep.has(r));
}

/** Com pesos (cliques por post), sorteia entre os primeiros candidatos: quem converte mais sai mais vezes */
export const PICK_AMONG = 8;
function weightedPick<T>(items: T[], weight: (q: T) => number, rng: () => number): T {
  const ws = items.map((q) => Math.max(0.05, weight(q) || 1));
  let r = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}
