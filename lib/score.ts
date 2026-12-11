/**
 * Nota de "quanto rende" de cada produto da fila (pedido do usuário em 11/12/2026).
 * Junta: comissão em reais, o quanto o grupo clica nesse tipo de produto, o desconto e o quão novo é.
 * Os melhores ganham a vez; a mistura (mix.ts) continua evitando produtos parecidos em sequência.
 */
export interface ScoreInput {
  price: number;
  listPrice?: number | null;
  /** fração (0.07 = 7%); sem valor usa a % padrão */
  commissionRate?: number | null;
  createdAt?: string | null;
  /** peso de cliques da rotina de desempenho (1 = normal, 2 = o grupo clica o dobro) */
  clickWeight?: number;
}

/** Produto com mais dias que isso sai da fila (preço e estoque mudam) */
export const MAX_QUEUE_DAYS = 3;

export function earnScore(it: ScoreInput, defaultRate: number, now = Date.now()): number {
  const rate = it.commissionRate && it.commissionRate > 0 ? it.commissionRate : defaultRate;
  // ganho esperado = comissão × chance de alguém comprar. Quanto mais caro, menos gente compra,
  // então o preço entra fraco (^0,25): um iPhone de R$ 3.600 vale ~2,4x um fone de R$ 100, não 36x.
  // Quem decide de verdade é a % de comissão, o desconto e o que o grupo clica.
  const money = rate * 100 * Math.pow(Math.max(Number(it.price), 1) / 100, 0.25);
  const list = Number(it.listPrice) || 0;
  const discount = list > it.price ? 1 - it.price / list : 0;
  const deal = 0.6 + Math.min(discount, 0.7); // sem desconto 0,6; 50% off 1,1
  const days = it.createdAt ? (now - Date.parse(it.createdAt)) / 864e5 : 0;
  const fresh = days < 1 ? 1 : days < 2 ? 0.85 : 0.7;
  return money * (it.clickWeight ?? 1) * deal * fresh;
}
