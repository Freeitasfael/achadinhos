import { describe, expect, it } from "vitest";
import { autoPick, choiceFor, dayBefore, inTheme, parseCfg, themeLabel, validChoice, weekdayOf } from "./day-theme";

describe("tema do dia", () => {
  it("configuração vazia: automático todos os dias", () => {
    const cfg = parseCfg(null);
    expect(cfg.week).toEqual(Array(7).fill("auto"));
    expect(cfg.today).toBeNull();
  });

  it("segue o plano da semana e a troca de hoje vale só hoje", () => {
    const week = ["auto", "calcados", "games", "off", "auto", "auto", "auto"];
    const cfg = parseCfg({ week, today: { day: "2026-12-18", choice: "moda_masculina" } });
    expect(weekdayOf("2026-12-21")).toBe(1); // segunda
    expect(choiceFor(cfg, "2026-12-21")).toBe("calcados");
    expect(choiceFor(cfg, "2026-12-23")).toBe("off");
    expect(choiceFor(cfg, "2026-12-18")).toBe("moda_masculina"); // sexta trocada
    expect(choiceFor(cfg, "2026-12-25")).toBe("auto"); // sexta seguinte volta ao plano
  });

  it("automático: o clique decide, sem repetir os últimos dias e sem categoria sem clique", () => {
    const cands = [
      { cat: "games", weight: 2, stock: 0 }, { cat: "moda_masculina", weight: 2, stock: 10 },
      { cat: "informatica", weight: 1.33, stock: 14 }, { cat: "beleza", weight: 0.5, stock: 40 },
    ];
    expect(autoPick(cands, [])).toBe("moda_masculina"); // mesmo clique: estoque desempata
    expect(autoPick(cands, ["moda_masculina"])).toBe("games"); // 2 × 0,75 = 1,5 ganha de 1,33 com fila cheia
    expect(autoPick(cands, ["moda_masculina", "games"])).toBe("informatica");
    expect(autoPick([{ cat: "pet", weight: 0.5, stock: 50 }], [])).toBeNull(); // sem clique nenhum: sem tema
  });

  it("reconhece o produto do tema pela categoria ou por palavra inteira do título", () => {
    const kws = ["tenis", "chinelo", "bota", "sapatenis"];
    expect(inTheme("calcados", { category: "calcados", title: "Qualquer" }, kws)).toBe(true);
    expect(inTheme("calcados", { category: "premium", title: "Tênis Nike Revolution 7" }, kws)).toBe(true);
    expect(inTheme("calcados", { category: "casa", title: "Botão de pressão kit" }, kws)).toBe(false);
    // só o começo do título: "controle" não pega a cortina de LED nem o projetor
    const games = ["controle", "headset gamer", "console", "jogo ps5"];
    expect(inTheme("games", { category: "natal", title: "Cortina de Luz LED com Controle Remoto" }, games)).toBe(false);
    expect(inTheme("games", { category: "premium", title: "Console Nintendo Switch OLED" }, games)).toBe(true);
    expect(inTheme("games", { category: "tech", title: "Headset Gamer HyperX Cloud" }, games)).toBe(true);
    expect(inTheme("games", { category: "tech", title: "Headset Bluetooth JBL" }, games)).toBe(false);
    expect(inTheme(null, { category: "calcados", title: "Tênis" }, kws)).toBe(false);
  });

  it("categoria que saiu da lista de palavras-chave vale como automático", () => {
    const cats = ["calcados", "games"];
    expect(validChoice("calcados", cats)).toBe("calcados");
    expect(validChoice("off", cats)).toBe("off");
    expect(validChoice("moda_antiga", cats)).toBe("auto");
  });

  it("datas e nomes", () => {
    expect(dayBefore("2026-12-01")).toBe("2026-11-30");
    expect(themeLabel("calcados")).toBe("Calçados e tênis");
    expect(themeLabel("nova_cat")).toBe("nova cat");
  });
});
