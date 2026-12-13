/**
 * Mesmo produto em outra loja? (pedido de 12/12/2026: comparar ML, Shopee e Amazon antes de postar)
 * Mais rígido que o "parecido" da fila: as medidas e o modelo têm que bater (128GB ≠ 256GB, 4L ≠ 12L, 127V ≠ 220V).
 */
import { fold } from "./text";
import { titleWords } from "./dedupe";

/** palavras com número: modelo e medidas ("a17", "128gb", "qp220", "12l", "1500w") */
export function specTokens(title: string): string[] {
  return [...new Set(fold(title).replace(/\b([a-z]{1,3})[-\u2010\u2011\u2013]\s?(\d{1,5})\b/g, "$1$2") // "L‑99" → "l99"
    .replace(/(\d)\s+(gb|tb|mb|ml|l|w|v|kg|g|mm|cm|pol|polegadas|mah)\b/g, "$1$2")
    .replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => /\d/.test(w) && /[a-z]/.test(w) && w.length >= 2))];
}

const UNIT = /^(\d+(?:[.,]\d+)?)(gb|tb|mb|ml|l|w|v|kg|g|mm|cm|pol|polegadas|mah)$/;

/** Duas medidas da mesma unidade com valor diferente = produto diferente */
function specsConflict(a: string[], b: string[]): boolean {
  const units = (xs: string[]) => { const m = new Map<string, Set<string>>(); for (const x of xs) { const u = x.match(UNIT); if (u) { if (!m.has(u[2])) m.set(u[2], new Set()); m.get(u[2])!.add(u[1]); } } return m; };
  const ua = units(a), ub = units(b);
  for (const [u, va] of ua) { const vb = ub.get(u); if (vb && ![...va].some((v) => vb.has(v))) return true; }
  return false;
}

const stem = (w: string) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w);
const ACCESSORY = /^(capa|capinha|pelicula|case|suporte|carregador|cabo|refil|filtro|tampa|cesto|forma|kit acessorio|controle remoto)\b/;

export function sameItem(a: string, b: string): boolean {
  // acessório × produto ("Capa Galaxy A17" × "Galaxy A17")
  if (ACCESSORY.test(fold(a).trim()) !== ACCESSORY.test(fold(b).trim())) return false;
  const A = new Set(titleWords(a).map(stem)), B = new Set(titleWords(b).map(stem));
  if (A.size < 2 || B.size < 2) return false;
  let common = 0; for (const w of A) if (B.has(w)) common++;
  // muitas palavras em comum, nos dois sentidos (nome curto de um não pode "caber" em qualquer coisa do outro)
  if (common < 3 || common / Math.min(A.size, B.size) < 0.75 || common / Math.max(A.size, B.size) < 0.5) return false;
  const sa = specTokens(a), sb = specTokens(b);
  if (specsConflict(sa, sb)) return false;
  // modelo (letra+número sem unidade, ex.: "a17", "qp220"): se os dois têm, pelo menos um igual
  const model = (xs: string[]) => xs.filter((x) => !UNIT.test(x));
  const ma = model(sa), mb = model(sb);
  if (ma.length && mb.length && !ma.some((x) => mb.includes(x))) return false;
  // sem modelo nem medida nos dois: só com o nome quase igual
  if (!sa.length && !sb.length && common / Math.max(A.size, B.size) < 0.7) return false;
  // um tem modelo e o outro não: não dá para ter certeza
  if (!!ma.length !== !!mb.length) return false;
  return true;
}

/** Texto curto para buscar o mesmo produto na outra loja: as primeiras palavras + modelo/medidas */
export function searchQuery(title: string): string {
  const specs = specTokens(title).slice(0, 3);
  const words = titleWords(title).filter((w) => !specs.includes(w)).slice(0, 5);
  return [...words, ...specs].join(" ").slice(0, 80);
}

/** Só troca se a outra loja for pelo menos 3% mais barata (diferença pequena não vale a troca) */
export const MIN_SAVING = 0.03;
export function isCheaper(other: number, ours: number): boolean {
  return other > 0 && other <= ours * (1 - MIN_SAVING) && other >= ours * 0.6; // muito mais barato: quase sempre é outra coisa (outro tamanho, kit menor)
}
