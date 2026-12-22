/** Pedido de exclusão de dados enviado pela Meta: apaga na hora e devolve o link para a pessoa conferir */
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { baseUrl } from "@/lib/grupo-visitas";
import { removeByAppUser, userFromMeta } from "@/lib/instagram";

export async function POST(req: Request) {
  const user = await userFromMeta(req);
  if (!user) return Response.json({ error: "assinatura inválida" }, { status: 400 });
  try {
    await removeByAppUser(user);
    const code = crypto.randomBytes(8).toString("hex");
    const { error } = await db.from("ig_deletions").insert({ code });
    if (error) throw new Error(error.message);
    return Response.json({ url: `${baseUrl(req)}/exclusao-dados?codigo=${code}`, confirmation_code: code });
  } catch (e) {
    console.log("[instagram] exclusão de dados falhou:", (e as Error).message);
    return Response.json({ error: "tente de novo" }, { status: 500 });
  }
}
