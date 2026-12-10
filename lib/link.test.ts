import { describe, expect, it } from "vitest";
import { linkSlug } from "./pipeline";

describe("link com o nome do produto", () => {
  it("usa as primeiras palavras do título, sem acento", () => {
    expect(linkSlug("Tenda Gazebo Sanfonada Articulada Luvinco 3x3m Azul")).toBe("tenda-gazebo-sanfonada");
    expect(linkSlug("Fritadeira Air Fryer Mondial 4L")).toBe("fritadeira-air-fryer");
    expect(linkSlug("Ração Golden para Gatos")).toBe("racao-golden-gatos");
  });
  it("pula palavras vazias e números soltos", () => {
    expect(linkSlug("Kit 3 Capa de Celular")).toBe("capa-celular");
  });
  it("não passa de 28 letras e nunca fica vazio", () => {
    expect(linkSlug("Superextraordinariamente Inacreditavelmente Bom").length).toBeLessThanOrEqual(28);
    expect(linkSlug("!!!")).toBe("oferta");
  });
});
