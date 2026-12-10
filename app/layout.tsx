import { Archivo, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import Nav from "./nav";
import { authEnabled } from "@/lib/session";

// Archivo com eixo de largura: condensada nos títulos, normal no texto. Mono para números e códigos.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-display", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata = { title: "Achadinhos" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${archivo.variable} ${mono.variable}`}><body>
      <div className="shell">
        <Nav showLogout={authEnabled()} />
        <main>{children}</main>
      </div>
    </body></html>
  );
}
