import { NextResponse, type NextRequest } from "next/server";

// Senha simples (Basic Auth) no painel. /r/* (links curtos) fica público.
export function middleware(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/r/")) return NextResponse.next();
  const pass = process.env.PANEL_PASSWORD;
  if (!pass) return NextResponse.next();
  const auth = req.headers.get("authorization")?.split(" ")[1];
  if (auth && atob(auth).split(":")[1] === pass) return NextResponse.next();
  return new NextResponse("Acesso restrito", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Achadinhos"' } });
}
export const config = { matcher: ["/((?!_next|favicon.ico).*)"] };
