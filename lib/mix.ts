/**
 * Mistura dos posts: em vez de mandar sempre o mais antigo da fila, escolhe entre os primeiros
 * o que for diferente dos últimos enviados (outra categoria e outro tipo de produto).
 * Ex.: entraram 5 aspiradores seguidos → saem espalhados no meio de outros produtos.
 */
export interface MixItem { id: string; title: string; category?: string | null; marketplace?: string | null }

/** Quantos itens do começo da fila entram na escolha (o resto espera a vez) */
export const MIX_WINDOW = 30;
/** Não repetir a categoria dos últimos N posts */
export const SAME_CATEGORY_GAP = 2;
/** Não mandar produto parecido com os últimos N posts */
export const SIMILAR_GAP = 6;

const words = (t: string) => new Set(
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2),
);

/** títulos parecidos: metade ou mais das palavras em comum ("Aspirador Vertical Mondial" × "Aspirador De Pó Vertical Wap") */
export function similar(a: string, b: string): boolean {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return false;
  let common = 0; for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size) >= 0.5;
}

/** mesmo "tipo" de produto: primeira palavra relevante igual (aspirador, fone, tenis...) */
function headWord(t: string): string { return [...words(t)][0] ?? ""; }

/**
 * Escolhe o próximo item. `queue` em ordem de chegada; `recent` = últimos enviados, do mais novo ao mais velho.
 * Prioridade: 1) categoria e tipo diferentes e nada parecido; 2) só nada parecido; 3) o mais antigo.
 */
export function pickNext<T extends MixItem>(queue: T[], recent: MixItem[]): T | undefined {
  const pool = queue.slice(0, MIX_WINDOW);
  if (!pool.length) return undefined;
  const lastCats = recent.slice(0, SAME_CATEGORY_GAP).map((r) => r.category).filter(Boolean);
  const lastHeads = recent.slice(0, SAME_CATEGORY_GAP).map((r) => headWord(r.title));
  const near = recent.slice(0, SIMILAR_GAP);
  const notSimilar = (q: T) => !near.some((r) => similar(r.title, q.title)) && !lastHeads.includes(headWord(q.title));
  return pool.find((q) => notSimilar(q) && !(q.category && lastCats.includes(q.category)))
    ?? pool.find(notSimilar)
    ?? pool[0];
}
