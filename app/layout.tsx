import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import Nav from "./nav";
import TableLabels from "./table-labels";
import { authEnabled } from "@/lib/session";

// Inter: limpa e legível no painel inteiro. Mono só para códigos de cupom.
const inter = Inter({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata = {
  title: "Achadinhos",
  // "Adicionar à tela de início" no celular abre como app, sem a barra do navegador
  appleWebApp: { capable: true, title: "Achadinhos", statusBarStyle: "default" as const },
};
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" as const, themeColor: "#fafaf9" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${mono.variable}`}><body>
      <div className="shell">
        <Nav showLogout={authEnabled()} />
        <main>{children}</main>
      </div>
      <TableLabels />
    </body></html>
  );
}
