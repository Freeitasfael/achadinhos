import { describe, expect, it } from "vitest";
import { isPeak, isStrong, OFF_PEAK_HOLD, PEAK_BOOST, peakFactor, strongCut } from "./peak";
import { dayAdjust, rankItems, sortRanked, THEME_BOOST } from "./ranking";
import { pickNext, themedWindow } from "./mix";

describe("horário de pico", () => {
  it("pico às 12h e das 20h às 22h59", () => {
    expect([11, 12, 13, 19, 20, 21, 22, 23].map(isPeak)).toEqual([false, true, false, false, true, true, true, false]);
  });

  it("oferta forte: até R$ 50 com 50% de desconto, ou nota no topo", () => {
    const cut = strongCut([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]); // 10% de 10 = só a melhor
    expect(cut).toBe(10);
    expect(isStrong({ price: 39.9, listPrice: 89.9 }, 1, cut)).toBe(true);
    expect(isStrong({ price: 39.9, listPrice: 59.9 }, 1, cut)).toBe(false); // só 33%
    expect(isStrong({ price: 120, listPrice: 400 }, 1, cut)).toBe(false); // caro
    expect(isStrong({ price: 120, listPrice: null }, 10, cut)).toBe(true); // nota no topo
    expect(strongCut([])).toBe(Infinity);
  });

  it("forte sobe no pico e é guardada fora dele; as outras não mudam", () => {
    expect(peakFactor(true, 21)).toBe(PEAK_BOOST);
    expect(peakFactor(true, 14)).toBe(OFF_PEAK_HOLD);
    expect(peakFactor(false, 21)).toBe(1);
    expect(PEAK_BOOST).toBeGreaterThan(1); expect(OFF_PEAK_HOLD).toBeLessThan(1);
  });

  it("nota final junta tema e pico", () => {
    const items = [
      { score: 1, price: 30, listPrice: 80, theme: false }, // forte (barata com 62%)
      { score: 1, price: 200, listPrice: 220, theme: true }, // do tema
      { score: 1, price: 200, listPrice: 220, theme: false },
      ...Array.from({ length: 40 }, () => ({ score: 2, price: 100, theme: false })), // as 10% melhores ficam aqui
    ];
    const [forte, tema, normal] = dayAdjust(items, 21);
    expect(forte).toBeCloseTo(PEAK_BOOST); expect(tema).toBeCloseTo(THEME_BOOST); expect(normal).toBeCloseTo(1);
    const [forteTarde] = dayAdjust(items, 15);
    expect(forteTarde).toBeCloseTo(OFF_PEAK_HOLD);
  });

  // fila de teste: 20 do tema (4 fortes) com nota base 1 e 30 de fora (6 fortes com nota base 4, que no pico valem 7,2 > 5 do tema)
  const others = ["Fone Bluetooth", "Ração Gato", "Café Torrado", "Panela Pressão", "Mouse Gamer", "Garrafa Térmica", "Camiseta Polo",
    "Cadeira Escritório", "Liquidificador Turbo", "Caderno Universitário", "Furadeira Impacto", "Boneca Bebê", "Perfume Floral",
    "Smartwatch Esportivo", "Toalha Banho", "Carregador Turbo", "Lâmpada Led", "Pote Hermético", "Mochila Escolar", "Escova Dental",
    "Travesseiro Nasa", "Luminária Mesa", "Shampoo Hidratante", "Jogo Cama", "Cafeteira Elétrica", "Tapete Sala", "Ventilador Coluna",
    "Óculos Sol", "Relógio Pulso", "Bolsa Feminina"];
  const cats = ["tech", "pet", "mercado", "cozinha", "games", "casa", "moda_masculina", "papelaria", "ferramentas", "brinquedos"];
  const brands = ["Nike", "Adidas", "Mizuno", "Olympikus", "Fila", "Puma", "Asics", "Vans", "Converse", "Reebok"];
  const fila = (theme: boolean) => [
    ...Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, offerId: `t${i}`, pin: null, theme, score: 1,
      price: i < 4 ? 30 : 200, listPrice: i < 4 ? 80 : 220, title: `Tênis ${brands[i % 10]} Linha${i}`, category: "calcados" })),
    ...others.map((t, i) => ({ id: `o${i}`, offerId: `o${i}`, pin: null, theme: false, score: i < 6 ? 4 : 1,
      price: i < 6 ? 30 : 100, listPrice: i < 6 ? 80 : 110, title: `${t} Modelo${i}`, category: cats[i % 10] })),
  ];

  it("pico com tema: o tema fica na frente dos fortes de fora; o pico só ordena dentro de cada grupo", () => {
    const items = fila(true);
    const ranked = rankItems(items, 21).map((r) => r.id);
    const lastTheme = Math.max(...ranked.map((id, i) => (id.startsWith("t") ? i : -1)));
    const firstOther = ranked.findIndex((id) => id.startsWith("o"));
    expect(lastTheme).toBeLessThan(firstOther); // todo o tema antes de qualquer um de fora
    expect(ranked.slice(0, 4).sort()).toEqual(["t0", "t1", "t2", "t3"]); // fortes do tema primeiro
    expect(ranked.slice(20, 26).sort()).toEqual(["o0", "o1", "o2", "o3", "o4", "o5"]); // fortes de fora antes dos fracos
    // sem a regra, o forte de fora passaria do tema no pico (7,2 contra 5)
    const adj = dayAdjust(items.map((b) => ({ ...b, theme: b.theme })), 21);
    expect(adj[20]).toBeGreaterThan(adj[4]);
    // fora do pico continua como antes (nota × tema, fortes um pouco guardados)
    expect(rankItems(items, 15).map((r) => r.id)).toEqual(sortRanked(items.map((b, i) => ({ ...b, score: dayAdjust(items, 15)[i] }))).map((r) => r.id));
  });

  it("pico com tema: o tema ainda sai em ~metade dos posts, nunca dois seguidos, e os fortes saem antes entre os de fora", () => {
    const isTheme = (q: { category?: string | null }) => q.category === "calcados";
    let seed = 5; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let left = fila(true);
    const sent: typeof left = [];
    for (let n = 0; n < 20; n++) {
      const byId = new Map(left.map((b) => [b.id, b]));
      const win = themedWindow(rankItems(left, 21)).map((r) => ({ ...byId.get(r.id)!, score: r.score }));
      const next = pickNext(win, [...sent].reverse(), (q) => q.score, rng, isTheme)!;
      sent.push(byId.get(next.id)!); left = left.filter((b) => b.id !== next.id);
    }
    for (let i = 1; i < sent.length; i++) expect(sent[i].theme && sent[i - 1].theme).toBe(false);
    const share = sent.filter((s) => s.theme).length / sent.length;
    expect(share).toBeGreaterThanOrEqual(0.4); expect(share).toBeLessThanOrEqual(0.5);
    const firstOthers = sent.filter((s) => !s.theme).slice(0, 6);
    expect(firstOthers.filter((s) => Number(s.id.slice(1)) < 6).length).toBeGreaterThanOrEqual(4);
  });

  it("pico sem tema (automático): igual a antes, fortes ×1,8 no pico e ×0,8 fora", () => {
    const items = fila(false);
    for (const hour of [12, 21, 9, 15]) {
      const expected = sortRanked(items.map((b, i) => ({ ...b, score: dayAdjust(items, hour)[i] }))).map((r) => r.id);
      expect(rankItems(items, hour).map((r) => r.id)).toEqual(expected);
    }
    const peak = rankItems(items, 21);
    expect(peak.find((r) => r.id === "o0")!.score).toBeCloseTo(4 * PEAK_BOOST);
    expect(peak.find((r) => r.id === "t0")!.score).toBeCloseTo(PEAK_BOOST); // barato com desconto: forte
    expect(rankItems(items, 15).find((r) => r.id === "o0")!.score).toBeCloseTo(4 * OFF_PEAK_HOLD);
    expect(peak.slice(0, 6).map((r) => r.id).sort()).toEqual(["o0", "o1", "o2", "o3", "o4", "o5"]);
  });
});
