/** Texto para comparar: minúsculas e sem acento ("Réplica Câmera" → "replica camera") */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Preço em reais: 1234.5 → "R$ 1.234,50" */
export const brl = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
