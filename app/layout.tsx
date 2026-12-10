import "./globals.css";
import Nav from "./nav";
import { authEnabled } from "@/lib/session";
export const metadata = { title: "Achadinhos" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR"><body>
      <div className="shell">
        <Nav showLogout={authEnabled()} />
        <main>{children}</main>
      </div>
    </body></html>
  );
}
