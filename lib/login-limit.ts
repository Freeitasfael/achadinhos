/**
 * Proteção contra força bruta no login: 5 erros em 15 min bloqueiam o IP por 15 min.
 * Em memória (o painel roda num processo só); reiniciar o servidor zera os contadores.
 */
export const MAX_FAILS = 5;
export const WINDOW_MS = 15 * 60 * 1000;

const fails = new Map<string, number[]>();

const recent = (ip: string, now: number) => (fails.get(ip) || []).filter((t) => now - t < WINDOW_MS);

/** minutos até liberar, ou 0 se pode tentar */
export function lockedFor(ip: string, now = Date.now()): number {
  const list = recent(ip, now);
  if (list.length < MAX_FAILS) return 0;
  return Math.max(1, Math.ceil((list[list.length - MAX_FAILS] + WINDOW_MS - now) / 60000));
}

export function registerFail(ip: string, now = Date.now()) {
  const list = recent(ip, now); list.push(now); fails.set(ip, list);
  if (fails.size > 5000) for (const [k, v] of fails) if (!recent(k, now).length || v.length === 0) fails.delete(k);
}

export function clearFails(ip: string) { fails.delete(ip); }

export function remaining(ip: string, now = Date.now()): number {
  return Math.max(0, MAX_FAILS - recent(ip, now).length);
}
