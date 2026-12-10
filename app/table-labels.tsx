"use client";
import { useEffect } from "react";

/**
 * Celular: cada linha de tabela vira um cartão. Para isso cada célula precisa saber o nome da coluna:
 * copia o texto do cabeçalho (th) para data-label, em todas as tabelas, e de novo quando a tela muda.
 * A 1ª coluna com nome vira o título do cartão (classe "lead").
 */
export default function TableLabels() {
  useEffect(() => {
    const label = () => {
      for (const table of document.querySelectorAll("table")) {
        const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent?.trim() || "");
        if (!heads.length) continue;
        const lead = heads.findIndex(Boolean);
        for (const tr of table.querySelectorAll("tbody tr")) {
          [...tr.children].forEach((td, i) => {
            if ((td as HTMLTableCellElement).colSpan > 1) return;
            if (heads[i] && td.getAttribute("data-label") !== heads[i]) td.setAttribute("data-label", heads[i]);
            td.classList.toggle("lead", i === lead);
          });
        }
      }
    };
    label();
    const mo = new MutationObserver(label);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return null;
}
