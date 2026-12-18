import { describe, expect, it } from "vitest";
import { MIX_WINDOW, pickNext, similar, themedWindow } from "./mix";

const it_ = (id: string, title: string, category = "casa") => ({ id, title, category });

describe("mistura dos posts", () => {
  it("reconhece produtos parecidos", () => {
    expect(similar("Aspirador De Pó Vertical Mondial", "Aspirador Vertical Mondial 2 em 1")).toBe(true);
    expect(similar("Aspirador De Pó Vertical Mondial", "Fone Bluetooth JBL")).toBe(false);
  });

  it("não manda outro aspirador logo depois de um aspirador", () => {
    const queue = [it_("1", "Aspirador Robô Xiaomi"), it_("2", "Aspirador Vertical Wap"), it_("3", "Fone Bluetooth JBL", "tech")];
    const recent = [it_("x", "Aspirador De Pó Mondial")];
    expect(pickNext(queue, recent)?.id).toBe("3");
  });

  it("evita repetir a categoria dos últimos 2 posts", () => {
    const queue = [it_("1", "Panela de Pressão", "cozinha"), it_("2", "Ração Golden 10kg", "pet")];
    const recent = [it_("a", "Air Fryer Mondial", "cozinha"), it_("b", "Fone JBL", "tech")];
    expect(pickNext(queue, recent)?.id).toBe("2");
  });

  it("5 aspiradores seguidos saem espalhados", () => {
    const queue = [
      ...["Robô", "Vertical", "Portátil", "Sem Fio", "Água e Pó"].map((m, i) => it_(`a${i}`, `Aspirador ${m}`)),
      it_("f", "Fone Bluetooth", "tech"), it_("r", "Ração Gato", "pet"), it_("c", "Café 1kg", "mercado"), it_("t", "Tênis Corrida", "calcados"),
    ];
    const sent: typeof queue = [];
    while (queue.length) {
      const next = pickNext(queue, [...sent].reverse())!;
      sent.push(next); queue.splice(queue.indexOf(next), 1);
    }
    const order = sent.map((s) => s.id);
    // enquanto há outros produtos na fila, nunca dois aspiradores seguidos
    const lastOther = Math.max(...order.map((id, i) => (id.startsWith("a") ? -1 : i)));
    for (let i = 1; i <= lastOther; i++) expect(order[i].startsWith("a") && order[i - 1].startsWith("a")).toBe(false);
    expect(order.slice(0, 5).filter((id) => id.startsWith("a"))).toHaveLength(1);
  });

  it("se só sobrar parecido, manda o mais antigo (a fila não trava)", () => {
    const queue = [it_("1", "Aspirador Robô"), it_("2", "Aspirador Vertical")];
    expect(pickNext(queue, [it_("x", "Aspirador Portátil")])?.id).toBe("1");
  });
  it("com pesos, a categoria que mais converte sai mais vezes", () => {
    const q = Array.from({ length: 8 }, (_, i) => ({ id: String(i), title: `Produto ${i} modelo${i}`, category: i % 2 ? "cozinha" : "pet" }));
    let seed = 1; const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let coz = 0;
    for (let n = 0; n < 400; n++) if (pickNext(q, [], (x) => (x.category === "cozinha" ? 2 : 0.5), rng)?.category === "cozinha") coz++;
    expect(coz).toBeGreaterThan(280);
  });
});

describe("tema do dia na mistura", () => {
  const isTheme = (q: { category?: string | null }) => q.category === "calcados";
  const shoe = (id: string, model: string) => ({ id, title: `Tênis Masculino ${model} Corrida`, category: "calcados" });

  it("produto do tema sai mesmo com outro do tema 2 posts atrás, mas nunca dois seguidos", () => {
    const queue = [shoe("t1", "Nike Revolution"), it_("c", "Café 1kg", "mercado")];
    const twoAgo = [it_("x", "Fone JBL", "tech"), shoe("y", "Adidas Runfalcon")];
    expect(pickNext(queue, twoAgo, undefined, Math.random, isTheme)?.id).toBe("t1");
    const justSent = [shoe("y", "Adidas Runfalcon"), it_("x", "Fone JBL", "tech")];
    expect(pickNext(queue, justSent, undefined, Math.random, isTheme)?.id).toBe("c");
  });

  it("não repete o produto quase igual nem no tema", () => {
    const queue = [shoe("t1", "Nike Revolution 7"), it_("c", "Café 1kg", "mercado")];
    const recent = [it_("x", "Fone JBL", "tech"), shoe("y", "Nike Revolution 7")];
    expect(pickNext(queue, recent, undefined, Math.random, isTheme)?.id).toBe("c");
  });

  it("com peso do tema, o tema ocupa perto de metade dos posts (nunca mais)", () => {
    const brands = ["Nike", "Adidas", "Mizuno", "Olympikus", "Fila", "Puma", "Asics", "Vans", "Converse", "Reebok", "Kappa", "Umbro"];
    const others = ["Fone Bluetooth", "Ração Gato", "Café Torrado", "Panela Pressão", "Mouse Gamer", "Garrafa Térmica", "Camiseta Polo",
      "Cadeira Gamer", "Liquidificador Turbo", "Caderno Universitário", "Furadeira Impacto", "Boneca Bebê", "Perfume Floral",
      "Smartwatch Esportivo", "Toalha Banho", "Carregador Turbo", "Lâmpada Led", "Pote Hermético"];
    const cats = ["tech", "pet", "mercado", "cozinha", "games", "casa", "moda_masculina", "games", "cozinha", "papelaria", "ferramentas", "brinquedos", "perfumaria", "tech", "casa", "celulares", "casa", "cozinha"];
    let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let share = 0;
    for (let run = 0; run < 20; run++) {
      const queue = [...brands.map((b, i) => ({ ...shoe(`t${i}`, `${b} Linha${i}`), w: 5 })),
        ...others.map((o, i) => ({ ...it_(`o${i}`, `${o} Modelo${i}`, cats[i]), w: 1 }))].sort((a, b) => b.w - a.w);
      const sent: typeof queue = [];
      for (let n = 0; n < 20; n++) {
        const next = pickNext(queue, [...sent].reverse(), (q) => q.w, rng, isTheme)!;
        sent.push(next); queue.splice(queue.indexOf(next), 1);
      }
      const ids = sent.map((s) => s.id);
      for (let i = 1; i < ids.length; i++) expect(ids[i].startsWith("t") && ids[i - 1].startsWith("t")).toBe(false);
      share += ids.filter((id) => id.startsWith("t")).length / ids.length / 20;
    }
    expect(share).toBeGreaterThanOrEqual(0.4);
    expect(share).toBeLessThanOrEqual(0.5);
  });

  it("sem produto do tema na fila, segue normal (não trava)", () => {
    const queue = [it_("c", "Café 1kg", "mercado"), it_("f", "Fone JBL", "tech")];
    expect(pickNext(queue, [], undefined, Math.random, isTheme)?.id).toBe("c");
  });
});

describe("tema do dia com muito estoque do tema", () => {
  const isTheme = (q: { category?: string | null }) => q.category === "calcados";

  it("janela: no máximo metade do tema, fixados sempre entram, completa se faltar dos outros", () => {
    const ranked = [
      ...Array.from({ length: 40 }, (_, i) => ({ id: `t${i}`, theme: true, pin: null as number | null })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `o${i}`, theme: false, pin: null as number | null })),
    ];
    const w = themedWindow(ranked);
    expect(w).toHaveLength(MIX_WINDOW);
    expect(w.filter((r) => !r.theme)).toHaveLength(5); // todos os de fora entram
    expect(w.map((r) => r.id).slice(0, 3)).toEqual(["t0", "t1", "t2"]); // mantém a ordem da nota
    const pinned = [{ id: "p", theme: true, pin: 0 }, ...ranked];
    expect(themedWindow(pinned)[0].id).toBe("p");
    const many = [...ranked, ...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, theme: false, pin: null }))];
    expect(themedWindow(many).filter((r) => r.theme)).toHaveLength(MIX_WINDOW / 2);
  });

  it("fila só do tema + poucos de fora, passando pelo corte da janela: nunca dois do tema seguidos nem parecidos", () => {
    const brands = ["Nike", "Adidas", "Mizuno", "Olympikus", "Fila", "Puma", "Asics", "Vans", "Converse", "Reebok"];
    // 60 do tema com nota alta (×5), muitos do mesmo modelo em cores diferentes; 6 de fora com nota baixa
    const all = [
      ...Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, title: `Tênis ${brands[i % 10]} Revolution Cor${i}`, category: "calcados", theme: true, pin: null, w: 5 + (i % 7) })),
      ...["Fone Bluetooth JBL", "Ração Gato Golden", "Café Torrado 1kg", "Panela Pressão Tramontina", "Mouse Gamer Logitech", "Garrafa Térmica Stanley"]
        .map((t, i) => ({ id: `o${i}`, title: t, category: ["tech", "pet", "mercado", "cozinha", "games", "casa"][i], theme: false, pin: null, w: 1 })),
    ].sort((a, b) => b.w - a.w);
    let seed = 11; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const sent: typeof all = [];
    for (let n = 0; n < 12; n++) {
      const win = themedWindow(all);
      const next = pickNext(win, [...sent].reverse(), (q) => q.w, rng, isTheme)!;
      sent.push(next); all.splice(all.indexOf(next), 1);
    }
    for (let i = 1; i < sent.length; i++) {
      expect(sent[i].theme && sent[i - 1].theme).toBe(false);
      if (sent[i].theme) for (const prev of sent.slice(Math.max(0, i - 6), i)) expect(similar(prev.title, sent[i].title, 0.8)).toBe(false);
    }
    expect(sent.filter((s) => s.theme)).toHaveLength(6); // metade dos 12
  });

  it("faixa extra: depois de um do tema, prefere um de fora mesmo do mesmo tipo do penúltimo", () => {
    const shoe = (id: string, m: string) => ({ id, title: `Tênis ${m} Corrida`, category: "calcados" });
    const queue = [shoe("t1", "Nike"), shoe("t2", "Adidas"), { id: "f", title: "Fone Sem Fio Philips", category: "tech" }];
    const recent = [shoe("y", "Mizuno"), { id: "z", title: "Fone Bluetooth JBL", category: "tech" }];
    expect(pickNext(queue, recent, undefined, Math.random, isTheme)?.id).toBe("f");
  });
});
