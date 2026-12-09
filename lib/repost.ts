/**
 * Regra de repetição: não repetir produto, a não ser que o preço tenha se mantido ou caído.
 *  - preço maior que o da última postagem → nunca repete
 *  - preço menor → pode repetir depois de DROP_GAP_DAYS
 *  - mesmo preço → pode repetir depois de SAME_GAP_DAYS (para o grupo não ver a mesma oferta toda hora)
 *  - já está na fila esperando envio → não entra de novo
 */
export const DROP_GAP_DAYS = 1;
export const SAME_GAP_DAYS = 3;
const DAY = 864e5;

export interface RepostInput {
  price: number;
  lastPostedPrice?: number | null;
  lastPostedAt?: string | Date | null;
  alreadyQueued?: boolean;
  now?: number;
}

/** Devolve o motivo para NÃO postar, ou null se pode postar */
export function repostBlockReason(i: RepostInput): string | null {
  if (i.alreadyQueued) return "já está na fila esperando envio";
  if (!i.lastPostedAt || i.lastPostedPrice == null) return null; // nunca postado
  const cents = (v: number) => Math.round(Number(v) * 100);
  const now = i.now ?? Date.now();
  const days = (now - new Date(i.lastPostedAt).getTime()) / DAY;
  const brl = (v: number) => `R$ ${Number(v).toFixed(2).replace(".", ",")}`;

  if (cents(i.price) > cents(i.lastPostedPrice))
    return `já postado por ${brl(i.lastPostedPrice)}; agora está mais caro (${brl(i.price)})`;
  if (cents(i.price) < cents(i.lastPostedPrice))
    return days < DROP_GAP_DAYS ? `preço caiu, mas foi postado há menos de ${DROP_GAP_DAYS} dia` : null;
  return days < SAME_GAP_DAYS ? `já postado pelo mesmo preço há menos de ${SAME_GAP_DAYS} dias` : null;
}
