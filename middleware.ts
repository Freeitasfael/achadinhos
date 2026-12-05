import { NextResponse, type NextRequest } from "next/server";

// Senha simples (Basic Auth) no painel. /r/* (links curtos) fica público.
export function middleware(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/r/") || req.nextUrl.pathname === "/api/health") return NextResponse.next();
  const pass = process.env.PANEL_PASSWORD;
  if (!pass) return NextResponse.next();
  const auth = req.headers.get("authorization")?.split(" ")[1];
  const given = auth ? atob(auth).split(":").slice(1).join(":") : null; // senha pode ter ":"
  if (given === pass) return NextResponse.next();
  return new NextResponse("Acesso restrito", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Achadinhos"' } });
}
export const config = { matcher: ["/((?!_next|favicon.ico).*)"] };
