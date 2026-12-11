import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/session";

/** Sair: apaga o cookie de sessão e volta para a tela de login */
export async function POST(req: NextRequest) {
  const url = req.nextUrl.clone();
  url.pathname = "/login"; url.search = "?saiu=1";
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  return res;
}
