import { describe, expect, it } from "vitest";
import { isAccessoryFor, mlSearchSlug, titleMatches } from "../worker/collectors/mercadolivre";

describe("busca de produtos", () => {
  it("monta o slug da URL de busca do ML", () => {
    expect(mlSearchSlug("Air Fryer 5 Litros")).toBe("air-fryer-5-litros");
    expect(mlSearchSlug("Ração  Gato  10kg!")).toBe("racao-gato-10kg");
  });
  it("título precisa ter todas as palavras da busca", () => {
    expect(titleMatches("Fritadeira Air Fryer Mondial 4L", "air fryer")).toBe(true);
    expect(titleMatches("Fritadeira Elétrica Mondial", "air fryer")).toBe(false);
    expect(titleMatches("Ração Golden Gatos Adultos", "ração gato")).toBe(true); // "gato" casa com "gatos"
  });
  it("descarta acessório do produto buscado", () => {
    expect(isAccessoryFor("3 Forma De Silicone Para Air Fryer", "air fryer")).toBe(true);
    expect(isAccessoryFor("Capa Compatível Com iPhone 15", "iphone 15")).toBe(true);
    expect(isAccessoryFor("Kit Acessórios Air Fryer", "air fryer")).toBe(true);
  });
  it("mantém o produto de verdade", () => {
    expect(isAccessoryFor("Fritadeira Air Fryer Mondial 4L", "air fryer")).toBe(false);
    expect(isAccessoryFor("Apple iPhone 15 128GB Preto", "iphone 15")).toBe(false);
  });
});

import { commissionPct, itemIdFromCard, mlItemId, similarTitles } from "../worker/collectors/mercadolivre";
describe("variedade nas buscas da coleta", () => {
  it("reconhece títulos quase iguais", () => {
    expect(similarTitles("Capa Capinha + Película Tela 3d Para Motorola", "Capa Capinha Aveludada + Película Para Motorola")).toBe(true);
    expect(similarTitles("Caneta Crown Esferográfica Hawai", "Caneta Preta Crown Hawai Esferográfica Slim")).toBe(true);
  });
  it("mantém produtos diferentes", () => {
    expect(similarTitles("Caneta Crown Esferográfica Hawai", "Caneta Tinteiro Pena Prata Presente Luxo")).toBe(false);
  });
});

describe("comissão do ML na página do produto", () => {
  it("lê a % da barra de afiliado", () => {
    expect(commissionPct(" GANHOS 5% Compartilhar ")).toBe(5);
    expect(commissionPct("GANHOS EXTRA 12,5%")).toBe(12.5);
    expect(commissionPct("Compartilhar")).toBeUndefined();
  });
});

describe("id do anúncio do ML", () => {
  it("pega do filtro do deal ou do link do anúncio; catálogo sozinho não serve", () => {
    expect(mlItemId("https://www.mercadolivre.com.br/monitor/p/MLB47900489?pdp_filters=item_id%3AMLB5350127318")).toBe("MLB5350127318");
    expect(mlItemId("https://produto.mercadolivre.com.br/MLB-1234567-fone-bluetooth")).toBe("MLB1234567");
    expect(mlItemId("https://www.mercadolivre.com.br/monitor/p/MLB47900489")).toBeUndefined();
  });
});

describe("id do anúncio no quadro do produto", () => {
  it("usa o único número que não é o do catálogo", () => {
    expect(itemIdFromCard(["MLB47900489", "MLB5350127318", "MLB-5350127318"], "MLB47900489")).toBe("MLB5350127318");
    expect(itemIdFromCard(["MLB47900489"], "MLB47900489")).toBeUndefined();
    expect(itemIdFromCard(["MLB5350127318", "MLB5350127999"], "MLB47900489")).toBeUndefined();
  });
});
