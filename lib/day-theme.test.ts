import { describe, expect, it } from "vitest";
import { choiceFor, inTheme, parseCfg, resolveTheme, themeLabel, themeSearchTerms, validChoice, weekdayOf } from "./day-theme";
import { mixedKeywords } from "./season";

describe("tema do dia", () => {
  it("configuração vazia: automático todos os dias", () => {
    const cfg = parseCfg(null);
    expect(cfg.week).toEqual(Array(7).fill("auto"));
    expect(cfg.today).toBeNull();
  });

  it("segue o plano da semana e a troca de hoje vale só hoje", () => {
    const week = ["auto", "calcados", "games", "auto", "auto", "auto", "auto"];
    const cfg = parseCfg({ week, today: { day: "2026-12-18", choice: "moda_masculina" } });
    expect(weekdayOf("2026-12-21")).toBe(1); // segunda
    expect(choiceFor(cfg, "2026-12-21")).toBe("calcados");
    expect(choiceFor(cfg, "2026-12-23")).toBe("auto");
    expect(choiceFor(cfg, "2026-12-18")).toBe("moda_masculina"); // sexta trocada
    expect(choiceFor(cfg, "2026-12-25")).toBe("auto"); // sexta seguinte volta ao plano
  });

  it("automático = sem tema: nenhuma categoria em destaque e coleta sem palavras do tema", () => {
    const niches = { calcados: ["tenis", "chinelo"], games: ["controle", "console"] };
    const cfg = parseCfg({ week: ["auto", "calcados", "auto", "auto", "auto", "auto", "auto"] });
    const auto = resolveTheme(cfg, "2026-12-18", niches); // sexta: automático
    expect(auto).toEqual({ cat: null, choice: "auto", keywords: [] });
    expect(inTheme(auto.cat, { category: "calcados", title: "Tênis Nike" }, auto.keywords)).toBe(false);
    // a coleta do automático é a mesma de sem tema nenhum (mesmo número de buscas, sem termos do tema)
    const kws: [string, string][] = [["casa", "organizador"], ["pet", "racao"], ["calcados", "tenis"]];
    const date = new Date("2026-12-18T15:00:00Z");
    for (const n of [8, 2]) for (const round of [0, 1, 2, 3])
      expect(mixedKeywords(kws, round, n, date, themeSearchTerms(auto))).toEqual(mixedKeywords(kws, round, n, date));
    expect(themeSearchTerms(auto)).toEqual([]);
    // segunda com categoria: tem tema
    const tema = resolveTheme(cfg, "2026-12-21", niches);
    expect(tema).toEqual({ cat: "calcados", choice: "calcados", keywords: ["tenis", "chinelo"] });
    expect(themeSearchTerms(tema)).toEqual([["calcados", "tenis"], ["calcados", "chinelo"]]);
    expect(mixedKeywords(kws, 0, 8, date, themeSearchTerms(tema)).length).toBeLessThanOrEqual(8); // nunca busca a mais
  });

  it("\"sem tema\" salvo antes (off) vale como automático, no plano e na troca de hoje", () => {
    const cfg = parseCfg({ week: ["off", "calcados", "off", "auto", "auto", "auto", "off"], today: { day: "2026-12-21", choice: "off" },
      history: { "2026-12-17": "games" } });
    expect(cfg.week).toEqual(["auto", "calcados", "auto", "auto", "auto", "auto", "auto"]);
    expect(cfg.today).toEqual({ day: "2026-12-21", choice: "auto" });
    expect("history" in cfg).toBe(false); // o histórico do automático antigo não é mais usado
    expect(resolveTheme(cfg, "2026-12-21", { calcados: ["tenis"] }).cat).toBeNull(); // troca de hoje para automático vence o plano
    expect(resolveTheme(cfg, "2026-12-28", { calcados: ["tenis"] }).cat).toBe("calcados"); // na segunda seguinte volta ao plano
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
    expect(validChoice("off", cats)).toBe("auto");
    expect(validChoice("auto", cats)).toBe("auto");
    expect(validChoice("moda_antiga", cats)).toBe("auto");
  });

  it("datas e nomes", () => {
    expect(themeLabel("calcados")).toBe("Calçados e tênis");
    expect(themeLabel("nova_cat")).toBe("nova cat");
  });
});
