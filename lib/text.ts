/** Texto para comparar: minúsculas e sem acento ("Réplica Câmera" → "replica camera") */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Preço em reais: 1234.5 → "R$ 1.234,50" */
export const brl = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Esconde chaves de API em mensagens de erro (nunca mostrar/gravar chave): sk-…, AIza…, "Bearer …" */
export function redact(s: string): string {
  return s.replace(/Bearer\s+\S+/gi, "Bearer [chave escondida]")
    .replace(/\b(access_token|client_secret)=[^&\s"']+/gi, "$1=[chave escondida]")
    .replace(/\bEAA[A-Za-z0-9]{10,}/g, "[chave escondida]") // acesso da Meta, que às vezes volta dentro da mensagem de erro
    .replace(/\b(sk-[A-Za-z0-9_-]{6,}|AIza[A-Za-z0-9_-]{10,}|sk-ant-[A-Za-z0-9_-]{6,})[^\s"']*/g, "[chave escondida]");
}

/** Chave colada com sujeira (espaço, quebra de linha, outra variável grudada): fica só a 1ª parte */
export const cleanSecret = (v: string) => v.trim().split(/\s+/)[0];
