/** Botão "Entrar no grupo": registra o toque (com a origem) e manda para o convite do WhatsApp */
import { groupInvite, saveGrupoEvento, visitOf } from "@/lib/grupo-visitas";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { origem, visitor, setCookie } = visitOf(req);
  const invite = await groupInvite();
  const location = invite ?? `/grupo${origem === "direto" ? "" : `?origem=${origem}`}`;
  if (invite) saveGrupoEvento("entrar", req, origem, visitor); // grava depois de responder

  const res = new Response(null, { status: 302, headers: { Location: location, "cache-control": "no-store", "x-robots-tag": "noindex" } });
  if (setCookie) res.headers.append("Set-Cookie", setCookie);
  return res;
}
