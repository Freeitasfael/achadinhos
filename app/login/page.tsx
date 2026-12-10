import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { clearFails, lockedFor, registerFail, remaining } from "@/lib/login-limit";
import { authEnabled, createSession, panelUser, readSession, safeNext, sameSecret, SESSION_COOKIE, SESSION_DAYS } from "@/lib/session";
export const dynamic = "force-dynamic";

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}

async function login(form: FormData) {
  "use server";
  const next = safeNext(form.get("next"));
  const back = (erro: string) => redirect(`/login?erro=${encodeURIComponent(erro)}&next=${encodeURIComponent(next)}`);
  if (!authEnabled()) redirect(next);

  const ip = await clientIp();
  const wait = lockedFor(ip);
  if (wait) back(`Muitas tentativas erradas. Tente de novo em ${wait} min.`);

  const user = String(form.get("user") || "").trim();
  const pass = String(form.get("password") || "");
  const expectedUser = panelUser();
  const userOk = !expectedUser || (await sameSecret(user.toLowerCase(), expectedUser.toLowerCase()));
  const passOk = await sameSecret(pass, process.env.PANEL_PASSWORD!);

  if (!userOk || !passOk) {
    registerFail(ip);
    await new Promise((r) => setTimeout(r, 700)); // atrasa robôs
    const left = remaining(ip);
    back(left ? `Usuário ou senha incorretos. Restam ${left} tentativa(s).` : "Muitas tentativas erradas. Tente de novo em 15 min.");
  }

  clearFails(ip);
  const remember = form.get("remember") === "on";
  (await cookies()).set(SESSION_COOKIE, await createSession(expectedUser || "admin", remember ? SESSION_DAYS : 1), {
    httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production",
    ...(remember ? { maxAge: SESSION_DAYS * 86400 } : {}), // sem "lembrar": some ao fechar o navegador
  });
  redirect(next);
}

export default async function Login({ searchParams }: { searchParams: Promise<{ erro?: string; next?: string; saiu?: string }> }) {
  const { erro, next, saiu } = await searchParams;
  const target = safeNext(next);
  if (!authEnabled() || (await readSession((await cookies()).get(SESSION_COOKIE)?.value))) redirect(target);
  const askUser = !!panelUser();

  return (
    <div style={{ minHeight: "80vh", display: "grid", placeItems: "center" }}>
      <form action={login} className="card" style={{ width: "100%", maxWidth: 360, display: "grid", gap: 14, padding: 28 }}>
        <div style={{ textAlign: "center" }}>
          <div className="brand" style={{ justifyContent: "center", color: "var(--text)", padding: 0, fontSize: 30 }}><i>%</i>Achadinhos</div>
          <p className="mut" style={{ margin: "8px 0 0" }}>Entre para acessar o painel</p>
        </div>
        {saiu && <p className="ok" style={{ margin: 0, textAlign: "center" }}>Você saiu do painel.</p>}
        {erro && <p className="bad" style={{ margin: 0, textAlign: "center" }}>{erro}</p>}
        <input type="hidden" name="next" value={target} />
        {askUser && (
          <label>Usuário
            <input name="user" required autoComplete="username" autoFocus style={{ width: "100%", marginTop: 4 }} />
          </label>
        )}
        <label>Senha
          <input name="password" type="password" required autoComplete="current-password" autoFocus={!askUser} style={{ width: "100%", marginTop: 4 }} />
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }} className="mut">
          <input type="checkbox" name="remember" defaultChecked /> Manter conectado por {SESSION_DAYS} dias
        </label>
        <button className="primary" style={{ padding: "10px 14px" }}>Entrar</button>
      </form>
    </div>
  );
}
