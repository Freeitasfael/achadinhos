"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/lib/icons";

const GROUPS: [string, [string, IconName, string][]][] = [
  ["Visão geral", [["/", "painel", "Painel"], ["/desempenho", "alvo", "Desempenho"], ["/calendario", "calendario", "Calendário"]]],
  ["Ofertas", [["/fila", "fila", "Fila de posts"], ["/ofertas", "escudo", "Avaliadas"], ["/busca", "busca", "Buscar produto"], ["/conversor", "link", "Conversor de link"], ["/amazon", "caixa", "Amazon"]]],
  ["Grupo", [["/campanhas", "campanha", "Campanhas"], ["/cupons", "cupom", "Cupons"], ["/radar", "radar", "Radar"], ["/grupos", "grupos", "Grupos e filas"], ["/whatsapp", "chat", "WhatsApp"], ["/instagram", "camera", "Instagram"]]],
  ["Sistema", [["/integracoes", "chave", "Integrações"], ["/config", "config", "Configurações"]]],
];

/** No celular: barra fixa embaixo com as telas mais usadas; o resto fica no botão "Menu" */
const TABS: [string, IconName, string][] = [
  ["/", "painel", "Painel"], ["/fila", "fila", "Fila"], ["/ofertas", "escudo", "Avaliadas"], ["/desempenho", "alvo", "Resultados"],
];

const isOn = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

/** Menu do painel: lateral no computador; barra de baixo + gaveta no celular. Escondido na tela de login. */
export default function Nav({ showLogout }: { showLogout: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => { document.body.style.overflow = open ? "hidden" : ""; }, [open]);
  if (path === "/login") return null;
  const current = GROUPS.flatMap(([, l]) => l).find(([href]) => isOn(path, href));
  const links = (
    <>
      {GROUPS.map(([sec, items]) => (
        <div key={sec}>
          <div className="sec">{sec}</div>
          {items.map(([href, ico, label]) => (
            <a key={href} href={href} className={isOn(path, href) ? "on" : ""}><Icon name={ico} />{label}</a>
          ))}
        </div>
      ))}
      {showLogout && <form action="/logout" method="post"><button><Icon name="sair" size={16} />Sair</button></form>}
    </>
  );
  return (
    <>
      <aside className="side">
        <div className="brand"><i>%</i>Achadinhos</div>
        {links}
      </aside>

      <header className="mtop"><div className="brand"><i>%</i>{current?.[2] ?? "Achadinhos"}</div></header>

      <nav className="mtabs" aria-label="Telas principais">
        {TABS.map(([href, ico, label]) => (
          <a key={href} href={href} className={isOn(path, href) && !open ? "on" : ""}><Icon name={ico} size={20} /><span>{label}</span></a>
        ))}
        <button type="button" className={open ? "on" : ""} onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name="menu" size={20} /><span>Menu</span>
        </button>
      </nav>

      {open && (
        <div className="msheet" onClick={() => setOpen(false)}>
          <div className="side" onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            {links}
          </div>
        </div>
      )}
    </>
  );
}
