"use client";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/lib/icons";

const GROUPS: [string, [string, IconName, string][]][] = [
  ["Visão geral", [["/", "painel", "Painel"], ["/desempenho", "alvo", "Desempenho"], ["/calendario", "calendario", "Calendário"]]],
  ["Ofertas", [["/fila", "fila", "Fila de posts"], ["/ofertas", "escudo", "Avaliadas"], ["/busca", "busca", "Buscar produto"], ["/amazon", "caixa", "Amazon"]]],
  ["Grupo", [["/campanhas", "campanha", "Campanhas"], ["/cupons", "cupom", "Cupons"], ["/grupos", "grupos", "Grupos e filas"], ["/whatsapp", "chat", "WhatsApp"]]],
  ["Sistema", [["/config", "config", "Configurações"]]],
];

/** Menu lateral do painel (escondido na tela de login) */
export default function Nav({ showLogout }: { showLogout: boolean }) {
  const path = usePathname();
  if (path === "/login") return null;
  return (
    <aside className="side">
      <div className="brand"><i>%</i>Achadinhos</div>
      {GROUPS.map(([sec, links]) => (
        <div key={sec}>
          <div className="sec">{sec}</div>
          {links.map(([href, ico, label]) => (
            <a key={href} href={href} className={(href === "/" ? path === "/" : path.startsWith(href)) ? "on" : ""}>
              <Icon name={ico} />{label}
            </a>
          ))}
        </div>
      ))}
      {showLogout && <form action="/logout" method="post"><button><Icon name="sair" size={16} />Sair</button></form>}
    </aside>
  );
}
