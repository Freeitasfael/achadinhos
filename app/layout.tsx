import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import Nav from "./nav";
import { authEnabled } from "@/lib/session";

// Inter: limpa e legível no painel inteiro. Mono só para códigos de cupom.
const inter = Inter({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata = { title: "Achadinhos" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${mono.variable}`}><body>
      <div className="shell">
        <Nav showLogout={authEnabled()} />
        <main>{children}</main>
      </div>
    </body></html>
  );
}
