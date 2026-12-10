import { describe, expect, it } from "vitest";
import { pickNext, similar } from "./mix";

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
