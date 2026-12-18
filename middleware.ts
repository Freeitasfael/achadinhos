import { NextResponse, type NextRequest } from "next/server";
import { authEnabled, readSession, SESSION_COOKIE } from "./lib/session";

// Login do painel (tela /login + cookie de sessão assinado). Links curtos /r/*, a página /grupo
// (com o botão /grupo/entrar e a imagem da prévia /grupo/og.png) e /api/health ficam públicos.
const PUBLIC_GRUPO = new Set(["/grupo", "/grupo/entrar", "/grupo/og.png"]);
const PUBLIC = (p: string) => p === "/login" || PUBLIC_GRUPO.has(p) || p.startsWith("/r/") || p === "/api/health";

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC(pathname) || !authEnabled()) return NextResponse.next();
  if (await readSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (pathname.startsWith("/api/")) return new NextResponse("Faça login no painel", { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}
export const config = { matcher: ["/((?!_next|favicon.ico).*)"] };
