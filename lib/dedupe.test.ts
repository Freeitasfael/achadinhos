import { describe, expect, it } from "vitest";
import { findDuplicates, productKey, sameProduct } from "./dedupe";

const item = (offerId: string, title: string, price: number, extra: Record<string, unknown> = {}) =>
  ({ offerId, title, marketplace: "mercadolivre", price, ...extra });

describe("filtro de parecidos na fila", () => {
  it("tipo do produto pelas 2 primeiras palavras que importam", () => {
    expect(productKey("Parafusadeira Furadeira De Impacto The Black Tools 21v")).toBe("parafusadeira furadeira");
    expect(productKey("Kit 2 Body Splash Ameixa Negra")).toBe("body splash");
    expect(productKey("Jogo De Panelas 10 Peças Antiaderente")).toBe("jogo panelas");
  });

  it("entre parecidos, fica o que rende mais comissão", () => {
    const d = findDuplicates([
      item("a", "Parafusadeira Furadeira De Impacto The Black Tools", 127.41),
      item("b", "Parafusadeira Furadeira C/ 2 Baterias Maleta Kit", 131.56),
      item("c", "Parafusadeira Furadeira Impacto Sem Fio 2 Baterias", 128.9),
      item("d", "Ventilador de Teto Sayonara POP", 45.99),
    ], 0.08);
    expect(d.map((x) => x.loser.offerId).sort()).toEqual(["a", "c"]);
    expect(d[0].winner.offerId).toBe("b");
  });

  it("usa a % real quando a loja informa (Shopee 12% ganha de ML mais caro a 8%)", () => {
    const d = findDuplicates([
      item("ml", "Fone Bluetooth Sem Fio JBL", 100),
      item("sp", "Fone Bluetooth TWS Pro", 80, { marketplace: "shopee", commissionRate: 0.12 }),
    ], 0.08);
    expect(d).toHaveLength(1);
    expect(d[0].winner.offerId).toBe("sp");
  });

  it("item travado (Amazon colada, horário marcado) nunca sai", () => {
    const d = findDuplicates([
      item("amz", "Cadeira Gamer Fox Racer", 500, { marketplace: "amazon", locked: true }),
      item("ml", "Cadeira Gamer Premium Escritório", 900),
    ], 0.08);
    expect(d).toEqual([]);
  });

  it("produtos diferentes não se misturam", () => {
    expect(findDuplicates([
      item("a", "Toalha de Mesa Natal", 40), item("b", "Toalha de Banho Gigante", 50), item("c", "iPhone 16e 128GB", 3000),
    ], 0.08)).toEqual([]);
  });
});

describe("mesmo produto com o nome em outra ordem", () => {
  it("junta", () => {
    expect(sameProduct("Borrifador de Azeite Spray 2 em 1 Vidro 500ml Dosador", "Spray Azeite Galheteiro 2 em 1 Porta Oleo Vidro Borrifador Dosador")).toBe(true);
    expect(sameProduct("NATAL! Kit com 4 Capas para Almofadas Decorativas Natal", "KIT 4 CAPAS DE ALMOFADAS DECORATIVAS NATAL PAPAI NOEL")).toBe(true);
    expect(sameProduct("Panos de Chão Gigante Microfibra Multiuso 60x80", "Pano de Chão Grande de Microfibra Gigante 60x80cm Multiuso")).toBe(true);
  });
  it("não junta acessório com o produto nem produtos diferentes da mesma marca", () => {
    expect(sameProduct("Capa Maquina de Lavar Electrolux Brastemp Consul todos", "Máquina de Lavar Brastemp 18Kg - BWF18AB")).toBe(false);
    expect(sameProduct("Mamadeira Buba Anticólica Easy Flow 330ml", "BICOS BUBA EASY FLOW ANTICÓLICA – EMBALAGEM DUPLA")).toBe(false);
    expect(sameProduct("Apple iPhone 15 (128 GB) - Azul - Distribuidor Autorizado", "Apple AirPods Pro 3 - Distribuidor Autorizado")).toBe(false);
  });
  it("na fila, borrifadores com nome diferente viram 1", () => {
    const d = findDuplicates([
      item("a", "Borrifador de Azeite Spray 2 em 1 Vidro 500ml Dosador", 21.9),
      item("b", "Spray Azeite Galheteiro 2 em 1 Porta Oleo Vidro Borrifador Dosador", 20),
      item("c", "Capa Maquina de Lavar Electrolux Brastemp", 36),
    ], 0.08);
    expect(d.map((x) => x.loser.offerId)).toEqual(["b"]);
  });
});
