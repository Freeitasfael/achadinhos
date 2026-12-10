"use client";
import { usePathname } from "next/navigation";

/** Menu do painel (escondido na tela de login) */
export default function Nav({ showLogout }: { showLogout: boolean }) {
  if (usePathname() === "/login") return null;
  return (
    <nav>
      <b>⚡ Achadinhos</b><a href="/">Painel</a><a href="/ofertas">Ofertas</a><a href="/grupos">Grupos e filas</a>
      <a href="/whatsapp">WhatsApp</a><a href="/busca">Buscar</a><a href="/campanhas">Campanhas</a><a href="/amazon">Amazon</a><a href="/config">Configurações</a>
      {showLogout && (
        <form action="/logout" method="post" style={{ marginLeft: "auto" }}><button>Sair</button></form>
      )}
    </nav>
  );
}
