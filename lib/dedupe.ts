/**
 * Filtro de "mais do mesmo" da fila: produtos do mesmo tipo (ex.: 6 parafusadeiras) viram um grupo
 * e só fica o que rende mais comissão (preço × % de comissão). Pedido do usuário em 10/12/2026.
 */
export interface DedupeItem {
  offerId: string;
  title: string;
  marketplace: string;
  price: number;
  /** fração (0.07 = 7%); sem valor usa a % padrão */
  commissionRate?: number | null;
  trust?: number | null;
  createdAt?: string;
  /** item escolhido a dedo (Amazon colada, horário marcado): nunca sai, mas pode ganhar */
  locked?: boolean;
}

export interface Duplicate { loser: DedupeItem; winner: DedupeItem }

const STOP = new Set(("kit com sem para pra de da do das dos uma um the and pro novo nova original lancamento " +
  "promocao oferta frete gratis cor pcs pecas unidade unidades distribuidor autorizado").split(" "));

export function titleWords(t: string): string[] {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ")
    .split(" ").filter((w) => w.length > 2 && !STOP.has(w) && !/^\d/.test(w));
}

/** tipo do produto: as 2 primeiras palavras que importam ("parafusadeira furadeira", "jogo panelas") */
export function productKey(title: string): string {
  return titleWords(title).slice(0, 2).join(" ");
}

/** mesmo tipo de produto (juntar por "palavras em comum" encadeava demais: iPhone ia parar junto com kit de ferramentas) */
export function sameKind(a: string, b: string): boolean {
  const k = productKey(a);
  return k.includes(" ") && k === productKey(b);
}

/** palavra sem plural simples ("panos" → "pano", "almofadas" → "almofada") */
const stem = (w: string) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w);

/**
 * Mesmo produto com o nome em outra ordem ("Borrifador de Azeite Spray" × "Spray Azeite Galheteiro… Borrifador"):
 * 80% ou mais das palavras em comum E o produto principal (1ª palavra) de cada um aparece no outro.
 * A 2ª regra evita juntar acessório com o produto ("Capa Máquina de Lavar" × "Máquina de Lavar Brastemp").
 */
export function sameProduct(a: string, b: string): boolean {
  const wa = titleWords(a).map(stem), wb = titleWords(b).map(stem);
  const A = new Set(wa), B = new Set(wb);
  if (A.size < 3 || B.size < 3) return false;
  if (!B.has(wa[0]) || !A.has(wb[0])) return false;
  let common = 0; for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size) >= 0.8;
}

/** comissão estimada em reais */
export function commissionOf(it: DedupeItem, defaultRate: number): number {
  const r = it.commissionRate && it.commissionRate > 0 ? it.commissionRate : defaultRate;
  return it.price * r;
}

/** melhor primeiro: mais comissão, depois score antigolpe maior, depois o mais antigo na fila */
function better(a: DedupeItem, b: DedupeItem, rate: number): number {
  return commissionOf(b, rate) - commissionOf(a, rate) || (b.trust ?? 0) - (a.trust ?? 0) ||
    String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? ""));
}

/** Agrupa os parecidos e devolve quem sai (e quem ficou no lugar). Grupo com item travado mantém os travados. */
export function findDuplicates(items: DedupeItem[], defaultRate: number): Duplicate[] {
  // 1) mesmo tipo (2 primeiras palavras); 2) junta grupos cujos itens são o mesmo produto com nome em outra ordem
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (i: number, j: number) => { parent[find(j)] = find(i); };
  const byKey = new Map<string, number>();
  items.forEach((it, i) => {
    const k = productKey(it.title);
    if (!k.includes(" ")) return;
    const j = byKey.get(k);
    if (j === undefined) byKey.set(k, i); else join(j, i);
  });
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++)
      if (find(i) !== find(j) && sameProduct(items[i].title, items[j].title)) join(i, j);

  const groups = new Map<number, DedupeItem[]>();
  items.forEach((it, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), it]); });
  const out: Duplicate[] = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const sorted = [...g].sort((a, b) => better(a, b, defaultRate));
    const winner = sorted[0];
    for (const it of sorted.slice(1)) if (!it.locked) out.push({ loser: it, winner });
  }
  return out;
}
