import { describe, expect, it } from "vitest";
import { addPrimeToPost, primeMemberPrice, dealsFromCards, dealsWindow, isAlcohol, parseDealCard, pickDeals, primeLines } from "./amazon-deals";

describe("parseDealCard", () => {
  it("lê % off, preço e preço cheio", () => {
    const d = parseDealCard("B0ABCDEF12", "Fone Bluetooth X", "35% off Ofertas 12.12 R$ 129,90 De: R$ 199,90 Fone Bluetooth X");
    expect(d).toMatchObject({ pctOff: 35, price: 129.9, listPrice: 199.9, prime: false });
  });
  it("marca Oferta Exclusiva Prime e preço com milhar", () => {
    const d = parseDealCard("B0ABCDEF13", "TV 50", "20% off Oferta Exclusiva Prime R$ 1.999,00 De: R$ 2.499,00");
    expect(d).toMatchObject({ pctOff: 20, price: 1999, listPrice: 2499, prime: true });
  });
  it("calcula o % quando o card não traz", () => {
    expect(parseDealCard("B0ABCDEF14", "Panela", "R$ 50,00 De: R$ 100,00").pctOff).toBe(50);
  });
});

describe("pickDeals", () => {
  const d = (asin: string, pctOff: number, price: number, title = "Produto", prime = false) =>
    ({ asin, title, price, listPrice: Math.round(price / (1 - pctOff / 100) * 100) / 100, pctOff, prime });
  it("filtra e ordena por % off, no máximo 8", () => {
    const list = [
      d("A000000001", 40, 100),
      d("A000000002", 29, 100), // pouco desconto
      d("A000000003", 50, 20), // barato demais
      d("A000000004", 60, 100, "Produto", true), // Prime: agora entra (o post avisa)
      d("A000000005", 70, 100, "Whisky Johnnie Walker 1L"), // bebida
      d("A000000006", 45, 100), // repetido recente
      d("A000000007", 55, 30),
      d("A000000001", 40, 100), // duplicado na página
    ];
    expect(pickDeals(list, new Set(["A000000006"])).map((x) => x.asin)).toEqual(["A000000004", "A000000007", "A000000001"]);
    const many = Array.from({ length: 12 }, (_, i) => d(`B00000000${i % 10}`.slice(0, 9) + String.fromCharCode(65 + i), 30 + i, 50));
    expect(pickDeals(many, new Set())).toHaveLength(8);
  });
  it("reconhece bebida alcoólica sem pegar palavras parecidas", () => {
    expect(isAlcohol("Vinho Tinto Casillero")).toBe(true);
    expect(isAlcohol("Cachaça 51")).toBe(true);
    expect(isAlcohol("Saquê Seco 750ml")).toBe(true);
    expect(isAlcohol("Kit Taças para Gin")).toBe(true);
    expect(isAlcohol("Vinheta de presente")).toBe(false);
    expect(isAlcohol("Aspirador Rumo X")).toBe(false);
  });
});

describe("dealsWindow", () => {
  it("só nas horas 9, 14 e 19 de São Paulo", () => {
    expect(dealsWindow(new Date("2026-12-15T12:30:00Z"))).toBe("2026-12-15@9"); // 9h30 em SP
    expect(dealsWindow(new Date("2026-12-15T17:05:00Z"))).toBe("2026-12-15@14");
    expect(dealsWindow(new Date("2026-12-15T22:59:00Z"))).toBe("2026-12-15@19");
    expect(dealsWindow(new Date("2026-12-15T13:00:00Z"))).toBeNull(); // 10h
  });
});

describe("dealsFromCards", () => {
  it("junta os links do mesmo produto (como na página /deals de 15/12)", () => {
    const u = (s: string) => `https://www.amazon.com.br/Whisky-Glenlivet/dp/B07FPZQZK4?ref=dlx_deals${s}`;
    const deals = dealsFromCards([
      { href: u(""), title: "Whisky The Glenlivet Founder's Reserve - 750 ml", text: "" },
      { href: u("_c2"), title: "", text: "34% off\nOferta\nPreço da Oferta: R$ 242,99\nR$242\n,\n99\nDe: \nDe: R$ 368,90\nR$368,90\n\nWhisky The Glenlivet Founder's Reserve - 750 ml" },
      { href: u("_rv#customerReviews"), title: "Ver avaliações de clientes", text: "4,8 de 51.601 avaliações globais5 estrelas 89%" },
      { href: "https://www.amazon.com.br/x/dp/B0FSCPXMT7?ref=a", title: "", text: "" }, // card sem preço: ignorado
      { href: "https://www.amazon.com.br/x/dp/B0FLZPJYYR?ref=a", title: "", text: "55% off\nOferta\nPreço da Oferta: R$ 116,89\nDe: R$ 259,90\n\nOster Moedor de Café Elétrico Inox" },
    ]);
    expect(deals).toEqual([
      { asin: "B07FPZQZK4", title: "Whisky The Glenlivet Founder's Reserve - 750 ml", price: 242.99, listPrice: 368.9, pctOff: 34, prime: false },
      { asin: "B0FLZPJYYR", title: "Oster Moedor de Café Elétrico Inox", price: 116.89, listPrice: 259.9, pctOff: 55, prime: false },
    ]);
    expect(pickDeals(deals, new Set()).map((d) => d.asin)).toEqual(["B0FLZPJYYR"]); // whisky fica de fora
  });
});

describe("cards vagos e preço cheio", () => {
  it("recusa \"Até X% off\" com faixa de preço", () => {
    const d = parseDealCard("B0ABCDEF20", "Kit Panelas", "Até 40% off Oferta R$ 19,90 - R$ 89,90 Kit Panelas");
    expect(d.price).toBeUndefined();
    expect(d.pctOff).toBeUndefined();
    expect(pickDeals([d], new Set())).toEqual([]);
  });
  it("recusa faixa de preço mesmo sem \"Até\"", () => {
    const d = parseDealCard("B0ABCDEF21", "Camisetas", "35% off R$ 39,90 – R$ 79,90 De: R$ 99,90");
    expect(pickDeals([{ ...d, title: "Camisetas" }], new Set())).toEqual([]);
  });
  it("não confunde \"12x de R$\" com preço cheio", () => {
    const d = parseDealCard("B0ABCDEF22", "Mochila", "45% off R$ 99,90 12x de R$ 8,32 De: R$ 189,90");
    expect(d).toMatchObject({ price: 99.9, listPrice: 189.9, pctOff: 45 });
    expect(pickDeals([d], new Set()).map((x) => x.asin)).toEqual(["B0ABCDEF22"]);
  });
  it("card sem \"De:\" fica de fora (sem preço cheio não dá para conferir o desconto)", () => {
    const d = parseDealCard("B0ABCDEF23", "Liquidificador", "50% off R$ 99,90 12x de R$ 8,32");
    expect(d.listPrice).toBeUndefined();
    expect(pickDeals([d], new Set())).toEqual([]);
  });
  it("% do card alto mas o cálculo pelo preço cheio dá menos de 30%", () => {
    const d = parseDealCard("B0ABCDEF24", "Cafeteira", "40% off R$ 89,90 De: R$ 119,90"); // na conta: 25%
    expect(pickDeals([d], new Set())).toEqual([]);
  });
});

describe("Prime", () => {
  it("reconhece Exclusiva, Exclusivo e Oferta Prime", () => {
    expect(parseDealCard("B0ABCDEF30", "Fone", "40% off Oferta Exclusiva Prime R$ 60,00 De: R$ 100,00 Fone").prime).toBe(true);
    expect(parseDealCard("B0ABCDEF31", "Fone", "40% off Exclusivo Prime R$ 60,00 De: R$ 100,00 Fone").prime).toBe(true);
    expect(parseDealCard("B0ABCDEF32", "Fone", "40% off Oferta Prime R$ 60,00 De: R$ 100,00 Fone").prime).toBe(true);
    expect(parseDealCard("B0ABCDEF33", "Fone", "40% off Oferta R$ 60,00 De: R$ 100,00 Fone").prime).toBe(false);
  });
  it("\"Prime\" só no nome do produto não conta", () => {
    const t = "Capa para Kindle Prime Reading";
    expect(parseDealCard("B0ABCDEF34", t, `40% off Oferta R$ 60,00 De: R$ 100,00 ${t}`).prime).toBe(false);
  });
  it("põe o aviso antes do link do produto, com a etiqueta recebida", () => {
    const post = "🎧 Fone bom\nFone X\n\nDe ~R$ 100,00~ por *R$ 60,00* (-40%)\n🛒 Amazon\n\n👉 https://x/r/fone-a1";
    const out = addPrimeToPost(post, "minhatag-20");
    expect(out).toBe("🎧 Fone bom\nFone X\n\nDe ~R$ 100,00~ por *R$ 60,00* (-40%)\n🛒 Amazon\n"
      + "⭐ *Preço exclusivo para assinantes Amazon Prime*\n"
      + "Ainda não é Prime? Teste 30 dias grátis 👉 https://www.amazon.com.br/prime?tag=minhatag-20\n\n👉 https://x/r/fone-a1");
    expect(addPrimeToPost(out, "minhatag-20")).toBe(out); // não repete
    expect(primeLines("a b")[1]).toContain("tag=a%20b");
  });
});

describe("marcas de bebida", () => {
  it("barra marcas e termos comuns", () => {
    for (const t of ["Cerveja Heineken Long Neck 330ml", "Kit Budweiser 6 latas", "Vodka Smirnoff 998ml", "Absolut 1L",
      "Cîroc Vodka", "Jack Daniel's Tennessee 1L", "Jack Daniel’s Honey", "Chivas Regal 12 anos", "Ballantine's Finest",
      "Jägermeister 700ml", "Aperol 750ml", "Campari 900ml", "Bacardi Carta Blanca", "Tanqueray London Dry",
      "Gordon's London Dry", "Licor 43 700ml", "Ypióca Ouro", "Drink pronto Skol Beats", "Espumante Chandon",
      "Chopp Brahma 5L", "Red Label 1L", "Old Parr 12 anos", "Buchanan's Deluxe", "Spaten 350ml", "Amstel lata",
      "Stella Artois 330ml", "Cerveja Corona Extra 330ml", "Corona long neck 6 unidades", "Bombay Sapphire 750ml"])
      expect(isAlcohol(t), t).toBe(true);
  });
  it("Corona e Bombay sem cara de bebida passam", () => {
    for (const t of ["Cadeira Corona Dobrável", "Chuveiro Corona Smart 5500W", "Capa Bombay para Notebook 15\"", "Almofada Bombay Azul"])
      expect(isAlcohol(t), t).toBe(false);
  });
});

describe("correções da revisão (05f42c6)", () => {
  const card = (extra: string) => parseDealCard("B0ABCDEF40", "Fone Bluetooth", `40% off ${extra} R$ 60,00 De: R$ 100,00 Fone Bluetooth`);
  it("Prime só com a frase da oferta", () => {
    expect(card("Entrega GRÁTIS para membros Prime").prime).toBe(false);
    expect(card("prime").prime).toBe(false); // só o selo
    expect(card("Prime Video incluso").prime).toBe(false);
    expect(card("Oferta Prime Day").prime).toBe(true); // Prime Day: só vale para assinante (pedido do Rafael)
    expect(card("Oferta Prime Video").prime).toBe(false);
    expect(card("Exclusivo Prime Reading").prime).toBe(false);
    expect(card("Oferta Prime Gaming").prime).toBe(false);
    expect(card("Oferta Exclusiva Prime").prime).toBe(true);
    expect(card("Exclusivo Prime").prime).toBe(true);
    expect(card("Oferta Prime").prime).toBe(true);
  });
  it("\"Economize até 10% com Programe e Poupe\" não deixa o card vago", () => {
    const d = card("Economize até 10% com Programe e Poupe");
    expect(d).toMatchObject({ price: 60, listPrice: 100, pctOff: 40 });
    expect(parseDealCard("B0ABCDEF41", "Kit", "Até 40% de desconto R$ 60,00 De: R$ 100,00 Kit").price).toBeUndefined();
    expect(parseDealCard("B0ABCDEF42", "Kit", "Até 40% off R$ 60,00 De: R$ 100,00 Kit").price).toBeUndefined();
  });
  it("acessórios e chuveiros não são bebida", () => {
    for (const t of ["Ducha Corona 220V 5,5 L/min", "Chuveiro Corona Extra 5500W", "Porta Long Neck Térmico",
      "Camiseta Black Label", "Balde de gelo para cerveja", "Copo gin tônica"])
      expect(isAlcohol(t), t).toBe(false);
    expect(isAlcohol("Long Neck 355ml 6 unidades")).toBe(true);
  });
  it("aviso Prime com o preço do assinante quando o card é mais barato que a página", () => {
    const post = "🎧 Fone\n\n💰 R$ 100,00\n\n👉 https://x/r/fone-a1";
    const ok = { dealPrice: 60, pagePrice: 100, createdAt: new Date(Date.now() - 3600_000) };
    const out = addPrimeToPost(post, " minhatag-20 ", ok);
    expect(out).toContain("⭐ *Assinante Amazon Prime paga R$ 60,00*");
    expect(out).toContain("Teste 30 dias grátis 👉 https://www.amazon.com.br/prime?tag=minhatag-20\n");
    expect(out).not.toContain("Preço exclusivo");
    expect(addPrimeToPost(out, "minhatag-20", ok)).toBe(out); // não repete
  });
  it("aviso Prime normal quando a página já mostra o mesmo preço (ou menor), ou sem preço do card", () => {
    const post = "🎧 Fone\n\n👉 https://x/r/fone-a1";
    for (const [card, page] of [[60, 60], [60, 59], [60, 61], [null, 60]] as const)
      expect(addPrimeToPost(post, "minhatag-20", { dealPrice: card, pagePrice: page, createdAt: new Date() })).toContain("⭐ *Preço exclusivo para assinantes Amazon Prime*");
  });
});

describe("correções da revisão (3c59a61/5d24d29): bebida com título de acessório", () => {
  it("recipiente com pack ou marca de bebida é bebida", () => {
    for (const t of ["Balde Heineken com 6 long necks 330ml", "Copo Heineken Kit com 6 latas 350ml", "Caneca Chopp Brahma",
      "Long Neck Stella 6 unidades", "Original Pilsen Lata 350ml 12 unidades", "Cerveja Eisenbahn Pilsen 350ml",
      "Itaipava 12 latas", "Michelob Ultra 330ml", "Beck's 6 long necks", "Antarctica Subzero 12 latas 350ml",
      "Petra Puro Malte 350ml 12 unidades", "Bohemia Pilsen Lata 350ml", "Colorado Appia 600ml", "Patagonia Amber Lager 740ml"])
      expect(isAlcohol(t), t).toBe(true);
  });
  it("acessórios, roupas e chuveiros continuam passando", () => {
    for (const t of ["Copo Stanley com Gin", "Copo Stanley 473ml", "Caneca Térmica 500ml", "Garrafa Térmica 1L",
      "Balde de gelo para cerveja", "Camiseta Black Label", "Camiseta Heineken", "Chuveiro Corona Extra 5500W",
      "Ducha Corona 220V 5,5 L/min", "Porta Long Neck Térmico", "Porta Lata Térmico", "Mochila Colorado", "Cadeira Petra"])
      expect(isAlcohol(t), t).toBe(false);
  });
});

describe("correções da revisão (3c59a61/5d24d29): preço do assinante", () => {
  const now = new Date("2026-12-15T15:00:00Z");
  const base = { dealPrice: 60, dealListPrice: 100, pagePrice: 80, pageListPrice: 100, createdAt: "2026-12-15T12:00:00Z", now };
  const generic = "⭐ *Preço exclusivo para assinantes Amazon Prime*";
  it("caso bom: mostra o preço do card", () => {
    expect(primeMemberPrice(base)).toBe(60);
    expect(primeLines("t", base)[0]).toMatch(/^⭐ \*Assinante Amazon Prime paga R\$\s60,00\*$/);
    // sem preço cheio no card ou na página: confere só o resto
    expect(primeMemberPrice({ ...base, dealListPrice: null })).toBe(60);
  });
  it("card absurdo (R$ 5 contra R$ 100 na página): aviso genérico", () => {
    expect(primeMemberPrice({ ...base, dealPrice: 5, pagePrice: 100 })).toBeNull();
    expect(primeLines("t", { ...base, dealPrice: 5, pagePrice: 100 })[0]).toBe(generic);
  });
  it("preço cheio do card muito diferente do da página: aviso genérico", () => {
    expect(primeMemberPrice({ ...base, dealListPrice: 150 })).toBeNull();
    expect(primeMemberPrice({ ...base, dealListPrice: 104 })).toBe(60); // 4%: ainda vale
  });
  it("link antigo (mais de 6 horas) ou sem data: aviso genérico", () => {
    expect(primeMemberPrice({ ...base, createdAt: "2026-12-15T08:59:00Z" })).toBeNull();
    expect(primeMemberPrice({ ...base, createdAt: null })).toBeNull();
    expect(primeLines("t", { ...base, createdAt: "2026-12-14T15:00:00Z" })[0]).toBe(generic);
  });
});

describe("correções da revisão (3c59a61/5d24d29): card que junta mais de um produto", () => {
  const dp = (asin: string) => `https://www.amazon.com.br/x/dp/${asin}?ref=dlx_deals`;
  it("links de dois produtos diferentes no mesmo card: recusa", () => {
    const text = "40% off\nOferta\nR$ 60,00\nDe: R$ 100,00\nFone Bluetooth X\n35% off\nR$ 130,00\nDe: R$ 200,00\nCaixa de Som Y";
    const deals = dealsFromCards([
      { href: dp("B0AAAAAAA1"), title: "Fone Bluetooth X", text, asins: ["B0AAAAAAA1", "B0BBBBBBB2"] },
      { href: dp("B0BBBBBBB2"), title: "Caixa de Som Y", text, asins: ["B0AAAAAAA1", "B0BBBBBBB2"] },
    ]);
    expect(deals).toEqual([]);
  });
  it("dois preços principais no texto (sem saber os links): recusa", () => {
    const text = "40% off\nOferta\nR$ 60,00\nDe: R$ 100,00\nFone Bluetooth X\n35% off\nR$ 130,00\nDe: R$ 200,00\nCaixa de Som Y";
    const d = parseDealCard("B0AAAAAAA1", "Fone Bluetooth X", text);
    expect(d.price).toBeUndefined();
    expect(pickDeals([d], new Set())).toEqual([]);
  });
  it("vários links do mesmo produto, parcela, \"Economize\" e preço partido em linhas continuam valendo", () => {
    const text = "45% off\nOferta\nR$99\n,\n90\nR$ 99,90\n12x de R$ 8,32\nEconomize R$ 5,00 com cupom\nDe: R$ 189,90\nR$189,90\nMochila Z";
    const deals = dealsFromCards([
      { href: dp("B0CCCCCCC3"), title: "Mochila Z", text, asins: ["B0CCCCCCC3", "b0ccccccc3"] },
    ]);
    expect(deals).toEqual([{ asin: "B0CCCCCCC3", title: "Mochila Z", price: 99.9, listPrice: 189.9, pctOff: 45, prime: false }]);
  });
});
