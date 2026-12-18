/**
 * Sazonalidade e cesta do dia a dia: de onde saem as palavras-chave da coleta, além da lista de nichos.
 * Mistura combinada com o usuário (10/12/2026): dia a dia 35%, estação 25%, em alta 20%, maior desconto 20%.
 * Enquanto o radar de tendências não existe, "em alta" e "maior desconto" saem da lista de nichos de sempre.
 */
export interface Theme { id: string; name: string; from: string; to: string; keywords: string[] }

/** Datas em MM-DD; "from" maior que "to" atravessa a virada do ano. Datas móveis (Carnaval, Páscoa, Mães, Pais) de 2027. */
export const THEMES: Theme[] = [
  { id: "natal", name: "Natal", from: "11-15", to: "12-24", keywords: ["arvore de natal", "enfeite de natal", "pisca pisca", "presente amigo secreto", "kit presente", "luz de natal", "guirlanda", "caneca presente", "toalha de mesa natal", "presente ate 50 reais", "decoracao de natal",
    "papai noel decorativo", "bola de natal", "festao de natal", "presepio", "vela decorativa natal", "cortina de led", "meia de natal", "gorro papai noel", "mesa posta natal", "kit enfeites arvore"] },
  { id: "reveillon", name: "Réveillon", from: "12-20", to: "01-01", keywords: ["vestido branco", "camisa branca", "taca de vidro", "decoracao ano novo", "sandalia branca"] },
  { id: "verao", name: "Verão e viagem", from: "12-15", to: "03-10", keywords: ["ventilador", "guarda sol", "cadeira de praia", "protetor solar", "bolsa termica", "biquini", "mala de viagem", "chinelo", "garrafa termica", "repelente"] },
  { id: "aulas", name: "Volta às aulas", from: "01-05", to: "02-28", keywords: ["mochila escolar", "estojo escolar", "caderno", "lancheira", "material escolar", "garrafa infantil", "tenis infantil"] },
  { id: "carnaval", name: "Carnaval", from: "01-20", to: "02-10", keywords: ["fantasia carnaval", "glitter", "pochete", "oculos de sol", "leque"] },
  { id: "consumidor", name: "Dia do Consumidor", from: "03-08", to: "03-15", keywords: [] },
  { id: "pascoa", name: "Páscoa", from: "03-10", to: "03-28", keywords: ["ovo de pascoa", "forma de chocolate", "cesta de pascoa", "chocolate"] },
  { id: "maes", name: "Dia das Mães", from: "04-20", to: "05-09", keywords: ["presente dia das maes", "perfume feminino", "bolsa feminina", "kit skincare", "relogio feminino"] },
  { id: "namorados", name: "Dia dos Namorados", from: "05-25", to: "06-12", keywords: ["presente namorado", "presente namorada", "perfume", "relogio", "caneca casal"] },
  { id: "inverno", name: "Inverno", from: "06-01", to: "08-31", keywords: ["cobertor", "aquecedor", "jaqueta", "meia termica", "pantufa", "manta"] },
  { id: "pais", name: "Dia dos Pais", from: "07-20", to: "08-08", keywords: ["presente dia dos pais", "perfume masculino", "carteira masculina", "relogio masculino", "kit churrasco"] },
  { id: "criancas", name: "Dia das Crianças", from: "09-20", to: "10-12", keywords: ["brinquedo", "lego", "boneca", "carrinho controle remoto", "jogo de tabuleiro"] },
  { id: "blackfriday", name: "Black Friday", from: "11-01", to: "11-30", keywords: ["smart tv", "air fryer", "smartphone", "notebook", "fone bluetooth"] },
];

/** Cesta do dia a dia do brasileiro: o que se compra toda semana ou todo mês */
export const DAILY_KEYWORDS = [
  "cafe", "papel higienico", "sabao em po", "detergente", "amaciante", "desodorante", "creme dental",
  "shampoo", "fralda", "lenco umedecido", "racao", "areia gato", "absorvente", "escova de dente",
  "pilha", "carregador", "cabo usb", "pano de prato", "esponja", "saco de lixo", "pote hermetico", "lampada led",
  // pedidos do usuário em 10/12/2026: comida, saúde em geral, kit emergência, escola
  "nutella", "creatina", "whey protein", "vitamina", "colageno", "omega 3", "magnesio", "termometro digital", "medidor de pressao", "oximetro", "balanca digital", "kit primeiros socorros", "lamparina", "radio portatil", "lanterna recarregavel", "material escolar",
];

const md = (d: Date) => {
  const p = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", month: "2-digit", day: "2-digit" }).formatToParts(d);
  return `${p.find((x) => x.type === "month")!.value}-${p.find((x) => x.type === "day")!.value}`;
};

/** Temas ativos na data (horário de Brasília) */
export function activeThemes(date = new Date()): Theme[] {
  const t = md(date);
  return THEMES.filter((th) => (th.from <= th.to ? t >= th.from && t <= th.to : t >= th.from || t <= th.to));
}

/** Palavras da estação, intercaladas entre os temas ativos (Natal, Réveillon, Verão…) */
export function seasonalKeywords(date = new Date()): [string, string][] {
  const lists = activeThemes(date).filter((t) => t.keywords.length).map((t) => t.keywords.map((k) => [t.id, k] as [string, string]));
  const out: [string, string][] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/** Fatia rotativa de uma lista: n itens a partir de round*n */
export function rotate<T>(list: T[], round: number, n: number): T[] {
  if (!list.length || n <= 0) return [];
  if (list.length <= n) return [...list];
  const start = ((round * n) % list.length + list.length) % list.length;
  return Array.from({ length: n }, (_, i) => list[(start + i) % list.length]);
}

/**
 * Palavras de uma coleta seguindo a mistura: ~35% dia a dia, ~25% estação, resto nichos (em alta + desconto).
 * Com 8 buscas: 3 dia a dia, 2 estação, 3 nichos. Com 2: alterna (dia a dia ou estação) + 1 nicho.
 */
/** Produtos de qualidade/marca, mesmo caros, para dar variedade (1 busca por coleta, rodando a lista) */
export const PREMIUM_KEYWORDS = [
  "iphone", "apple watch", "airpods", "playstation 5", "xbox series", "nintendo switch", "galaxy s25",
  "havaianas", "nike tenis", "adidas tenis", "stanley copo", "jbl caixa de som", "kindle",
  "maquiagem boca rosa", "base mac", "perfume importado", "natura perfume", "o boticario perfume",
  "air fryer philips walita", "aspirador robo xiaomi", "smart tv samsung", "notebook dell",
  // pedidos do usuário em 10/12/2026: beleza e cabelo de marca
  "skin care coreano", "perfume", "shampoo kerastase", "shampoo wella", "shampoo senscience",
];

/**
 * Tema do dia (lib/day-theme.ts): parte das buscas que JÁ acontecem passa a usar as palavras do tema.
 * Não aumenta o número de buscas: com 8 buscas, 3 viram do tema; com 2 (Mercado Livre), 1 a cada 2 coletas.
 */
export const THEME_SEARCH_SHARE = 3 / 8;

export function mixedKeywords(niche: [string, string][], round: number, n: number, date = new Date(), theme: [string, string][] = []): [string, string][] {
  const nt = !theme.length || n <= 0 ? 0 : n >= 4 ? Math.round(n * THEME_SEARCH_SHARE) : round % 2 === 0 ? 1 : 0;
  const themed = rotate(theme, n >= 4 ? round : Math.floor(round / 2), nt);
  const seen = new Set<string>();
  // o resto segue a mistura de sempre, com menos buscas; o corte final garante que nunca passa de n
  return [...themed, ...baseMix(niche, round, n - nt, date)].filter(([, k]) => !seen.has(k) && seen.add(k)).slice(0, n);
}

function baseMix(niche: [string, string][], round: number, n: number, date: Date): [string, string][] {
  if (n <= 0) return [];
  const season = seasonalKeywords(date);
  const daily = DAILY_KEYWORDS.map((k) => ["dia_a_dia", k] as [string, string]);
  let nd = Math.round(n * 0.35), ns = Math.round(n * 0.25);
  if (n <= 2) { nd = round % 2 === 0 ? 1 : 0; ns = 1 - nd; }
  if (!season.length) { nd += ns; ns = 0; }
  // 1 busca premium: com 8 buscas sempre; com 2 buscas, a cada 3 coletas no lugar do nicho
  const np = n >= 4 ? 1 : round % 3 === 2 ? 1 : 0;
  const nn = Math.max(0, n - nd - ns - np);
  const premium = PREMIUM_KEYWORDS.map((k) => ["premium", k] as [string, string]);
  const picked = [...rotate(daily, round, nd), ...rotate(season, round, ns), ...rotate(premium, round, np), ...rotate(niche, round, nn)];
  const seen = new Set<string>();
  return picked.filter(([, k]) => !seen.has(k) && seen.add(k));
}

/** Datas que vendedores colocam no título; só ficam no post se a data estiver na época */
const TITLE_DATES: { theme: string; re: RegExp }[] = [
  { theme: "pais", re: /dia\s+dos\s+pais/i },
  { theme: "maes", re: /dia\s+das\s+m[ãa]es/i },
  { theme: "namorados", re: /dia\s+dos\s+namorados/i },
  { theme: "criancas", re: /dia\s+das\s+crian[çc]as/i },
  { theme: "pascoa", re: /p[áa]scoa/i },
  { theme: "natal", re: /\bnatal(ino|ina)?\b/i },
  { theme: "blackfriday", re: /black\s*friday/i },
  { theme: "carnaval", re: /carnaval/i },
  { theme: "aulas", re: /volta\s+[àa]s\s+aulas/i },
];

/**
 * Tira do título menções a datas fora de época ("Presente para o Dia dos Pais" em dezembro).
 * Corta o trecho entre separadores (. , - | /) que contém a data; se a data for o produto em si
 * (ex.: "Ovo de Páscoa"), só some quando o trecho não é o título inteiro.
 */
export function cleanSeasonalTitle(title: string, date = new Date()): string {
  const active = new Set(activeThemes(date).map((t) => t.id));
  const parts = title.split(/(\s*[.,|/]\s+|\s+[-–]\s+)/);
  const keep: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const seg = parts[i];
    const off = TITLE_DATES.some((d) => !active.has(d.theme) && d.re.test(seg));
    if (off && parts.length > 1) continue;
    if (keep.length) keep.push(parts[i - 1] ?? " ");
    keep.push(seg);
  }
  let out = keep.join("").replace(/^\s*[.,|/–-]\s*/, "").trim();
  // sobrou "para o Dia dos Pais" no meio de um trecho só: remove a expressão
  for (const d of TITLE_DATES) if (!active.has(d.theme)) {
    out = out.replace(new RegExp(`\\s*(presente\\s+)?(para|pro|p\\/)?\\s*(o|a)?\\s*${d.re.source}`, "i"), "").trim();
  }
  return out.replace(/[\s.,|/–-]+$/, "") || title;
}
