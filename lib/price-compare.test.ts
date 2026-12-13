import { describe, expect, it } from "vitest";
import { isCheaper, sameItem, searchQuery, specTokens } from "./price-compare";

describe("mesmo produto em outra loja", () => {
  it("mesmo produto com o nome em outra ordem", () => {
    expect(sameItem("Air Fryer Philco 4L Revestimento Redstone 1500W PAF40", "Fritadeira Air Fryer Philco PAF40 4L 1500W Redstone")).toBe(true);
  });
  it("capacidade diferente não é o mesmo produto", () => {
    expect(sameItem("Celular Samsung Galaxy A17 128GB 4GB RAM Preto", "Celular Samsung Galaxy A17 256GB 8GB RAM Preto")).toBe(false);
    expect(sameItem("Air Fryer Mondial 4L Preta Family", "Air Fryer Mondial 12L Preta Family")).toBe(false);
  });
  it("modelo diferente não é o mesmo produto", () => {
    expect(sameItem("Celular Samsung Galaxy A17 128GB Preto", "Celular Samsung Galaxy A16 128GB Preto")).toBe(false);
  });
  it("busca curta com o modelo", () => {
    expect(specTokens("Galaxy A17 128 GB")).toEqual(["a17", "128gb"]);
    expect(searchQuery("Celular Samsung Galaxy A17 128GB 4GB RAM Preto")).toContain("a17");
  });
  it("só troca com 3% ou mais de economia", () => {
    expect(isCheaper(98, 100)).toBe(false);
    expect(isCheaper(96, 100)).toBe(true);
    expect(isCheaper(50, 100)).toBe(false);
  });
});

describe("travas", () => {
  it("acessório não é o produto", () => {
    expect(sameItem("Capa Capinha Samsung Galaxy A17 Transparente", "Celular Samsung Galaxy A17 128GB Preto")).toBe(false);
  });
  it("produtos diferentes da mesma marca", () => {
    expect(sameItem("Liquidificador Mondial Turbo 1200W", "Air Fryer Mondial 4L 1500W")).toBe(false);
  });
});

describe("casos reais da fila que NÃO são o mesmo produto", () => {
  const no: [string, string][] = [
    ["Kit 6 12 18 Enfeites de Natal para Árvore Pendente", "Kit C/ 12 Flor Natalina Decoração Árvore Natal"],
    ["Wella Invigo Nutri Enrich Kit Shampoo/Condicionador", "Kit Fusion Shampoo & Máscara - Wella Professionals"],
    ["Liquidificador Mondial L‑99 Turbo 550 W 3 Velocidades", "Liquidificador Pratic Turbo, Mondial, 550W - L-28"],
    ["Pano de Chão Microfibra Extra Grande 60x80 Limpeza", "Sabão Em Pó Cif Limpeza Profissional 2,4kg Limpeza"],
    ["Multivitamínico 120 Cáps. - Suplemento Completo Growth", "Creatina Growth Supplements Monohidratada em pó 250g"],
    ["Furadeira Parafusadeira de Impacto Brushless 21V", "Parafusadeira e Furadeira a Bateria 12V 25Nm"],
    ["Kit 10 Fio Fada Cordão Luz Decoração COMMLITE", "Pisca Pisca de Natal Cordão 100 Leds 10 m 8 Funções"],
  ];
  for (const [a, b] of no) it(a.slice(0, 30), () => { expect(sameItem(a, b)).toBe(false); expect(sameItem(b, a)).toBe(false); });
});
