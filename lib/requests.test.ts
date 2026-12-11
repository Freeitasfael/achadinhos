import { describe, expect, it } from "vitest";
import { answerText, parseRequest, pickOptions } from "./requests";
import { isAccessoryFor } from "../worker/collectors/mercadolivre";

describe("pedido no grupo", () => {
  it("entende os jeitos comuns de pedir", () => {
    expect(parseRequest("Procuro uma air fryer")).toBe("air fryer");
    expect(parseRequest("procurando fone bluetooth jbl!!")).toBe("fone bluetooth jbl");
    expect(parseRequest("Tô procurando um tênis de corrida por favor")).toBe("tenis de corrida");
    expect(parseRequest("alguém tem promo de whey?")).toBe("whey");
    expect(parseRequest("Alguém sabe onde compra creatina")).toBe("creatina");
    expect(parseRequest("tem oferta de fralda pampers?")).toBe("fralda pampers");
    expect(parseRequest("busca smart tv 50")).toBe("smart tv 50");
  });
  it("conversa normal não vira pedido", () => {
    expect(parseRequest("bom dia gente")).toBeNull();
    expect(parseRequest("comprei a air fryer, chegou rápido")).toBeNull();
    expect(parseRequest("procuro")).toBeNull();
    expect(parseRequest("procuro https://shopee.com.br/x")).toBeNull();
    expect(parseRequest("procuro um presente para minha mãe que goste de jardinagem e plantas de casa")).toBeNull(); // longo demais
  });
  it("escolhe a de melhor custo-benefício e a mais barata confiável", () => {
    const r = [
      { price: 50, score: 70, approved: true, affiliateUrl: "a" },
      { price: 40, score: 60, approved: false, affiliateUrl: "b" },
      { price: 80, score: 95, approved: true, affiliateUrl: "c" },
      { price: 60, score: 99, approved: true },
    ];
    expect(pickOptions(r).map((x) => x.affiliateUrl)).toEqual(["c", "a"]);
    expect(pickOptions([r[0]])).toHaveLength(1);
    expect(pickOptions([r[1]])).toHaveLength(0);
  });
  it("acessório não conta como o produto buscado", () => {
    expect(isAccessoryFor("50 Forma Air Fryer Descartável Protetora", "air fryer")).toBe(true);
    expect(isAccessoryFor("Tapete Redondo Air Fryer Silicone", "air fryer")).toBe(true);
    expect(isAccessoryFor("Botão Airfryer Regulador Timer", "air fryer")).toBe(true);
    expect(isAccessoryFor("Kit 4 Cestos Silicone Air Fryer Antiaderente", "air fryer")).toBe(true);
    expect(isAccessoryFor("Air Fryer Elgin Facilita Fry 3,5L 1400W", "air fryer")).toBe(false);
    expect(isAccessoryFor("Capa de Chuva Motoqueiro", "capa de chuva")).toBe(false);
  });
  it("monta a resposta", () => {
    const t = answerText("air fryer", "Maria Silva", [{ title: "Air Fryer Mondial 4L", price: 299.9, listPrice: 499.9, link: "https://x/r/a", store: "Shopee", official: true }]);
    expect(t).toContain("Achei pra você, Maria!");
    expect(t).toContain("(-40%)");
    expect(answerText("xyz", null, [])).toContain("não achei nenhuma oferta confiável");
  });
});
