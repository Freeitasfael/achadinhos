// Origem de quem abre a página pública /grupo (ex.: /grupo?origem=insta). Funções puras (origem.test.ts).

/** "Insta Stories!" → "insta-stories"; "Indicação" → "indicacao"; vazio → "direto". Só [a-z0-9_-], até 30 letras. */
export function normalizeOrigem(raw: string | null | undefined): string {
  const s = (raw ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // tira acento
    .toLowerCase().trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 30);
  return s || "direto";
}

export type GrupoEvento = { at: string; kind: "visita" | "entrar"; origem: string; visitor: string | null };

/**
 * Por origem: pessoas diferentes que abriram a página, pessoas que tocaram em "Entrar" e a taxa (%).
 * Quem tocou em Entrar conta como visita mesmo se a abertura não foi registrada.
 */
export function porOrigem(rows: GrupoEvento[], sinceIso: string) {
  const m = new Map<string, { visit: Set<string>; join: Set<string> }>();
  rows.forEach((r, i) => {
    if (r.at < sinceIso) return;
    const o = m.get(r.origem) ?? m.set(r.origem, { visit: new Set(), join: new Set() }).get(r.origem)!;
    const who = r.visitor || `anon-${i}`;
    o.visit.add(who);
    if (r.kind === "entrar") o.join.add(who);
  });
  return [...m].map(([origem, x]) => ({
    origem, pessoas: x.visit.size, entrar: x.join.size,
    taxa: x.visit.size ? Math.round((x.join.size / x.visit.size) * 100) : 0,
  })).sort((a, b) => b.pessoas - a.pessoas || b.entrar - a.entrar);
}
