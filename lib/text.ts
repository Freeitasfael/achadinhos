/** Texto para comparar: minúsculas e sem acento ("Réplica Câmera" → "replica camera") */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
