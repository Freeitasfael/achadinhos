import "./globals.css";
export const metadata = { title: "Achadinhos" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR"><body>
      <nav><b>⚡ Achadinhos</b><a href="/">Painel</a><a href="/ofertas">Ofertas</a><a href="/grupos">Grupos e filas</a><a href="/whatsapp">WhatsApp</a><a href="/busca">Buscar</a><a href="/amazon">Amazon</a><a href="/config">Configurações</a></nav>
      <main>{children}</main>
    </body></html>
  );
}
