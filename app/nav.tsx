"use client";
import { usePathname } from "next/navigation";

const GROUPS: [string, [string, string, string][]][] = [
  ["Visão geral", [["/", "📊", "Painel"], ["/calendario", "📅", "Calendário"]]],
  ["Ofertas", [["/fila", "🧺", "Fila de posts"], ["/ofertas", "🛡️", "Avaliadas"], ["/busca", "🔎", "Buscar produto"], ["/amazon", "📦", "Amazon"]]],
  ["Grupo", [["/campanhas", "📣", "Campanhas"], ["/cupons", "🎟️", "Cupons"], ["/grupos", "👥", "Grupos e filas"], ["/whatsapp", "💬", "WhatsApp"]]],
  ["Sistema", [["/config", "⚙️", "Configurações"]]],
];

/** Menu lateral do painel (escondido na tela de login) */
export default function Nav({ showLogout }: { showLogout: boolean }) {
  const path = usePathname();
  if (path === "/login") return null;
  return (
    <aside className="side">
      <div className="brand"><i>⚡</i>Achadinhos</div>
      {GROUPS.map(([sec, links]) => (
        <div key={sec}>
          <div className="sec">{sec}</div>
          {links.map(([href, ico, label]) => (
            <a key={href} href={href} className={(href === "/" ? path === "/" : path.startsWith(href)) ? "on" : ""}>
              <span>{ico}</span>{label}
            </a>
          ))}
        </div>
      ))}
      {showLogout && <form action="/logout" method="post"><button className="ghost">Sair</button></form>}
    </aside>
  );
}
