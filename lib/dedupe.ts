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
  "promocao oferta frete gratis cor pcs pecas unidades").split(" "));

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
  const groups = new Map<string, DedupeItem[]>();
  for (const it of items) {
    const k = productKey(it.title);
    if (k.includes(" ")) groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  const out: Duplicate[] = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const sorted = [...g].sort((a, b) => better(a, b, defaultRate));
    const winner = sorted[0];
    for (const it of sorted.slice(1)) if (!it.locked) out.push({ loser: it, winner });
  }
  return out;
}
