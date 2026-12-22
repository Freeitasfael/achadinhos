/** A Meta avisa aqui quando a pessoa retira o acesso no Instagram: apaga a conta e avisa no painel */
import { db } from "@/lib/db";
import { removeByAppUser, userFromMeta } from "@/lib/instagram";

export async function POST(req: Request) {
  const user = await userFromMeta(req);
  if (!user) return Response.json({ error: "assinatura inválida" }, { status: 400 });
  try {
    if (await removeByAppUser(user)) await db.from("alerts").insert({ level: "warn", message: "Instagram: uma conta retirou o acesso do sistema. Para voltar a usar, conecte de novo na tela Instagram." });
    return Response.json({ ok: true });
  } catch (e) {
    console.log("[instagram] desautorizar falhou:", (e as Error).message);
    return Response.json({ error: "tente de novo" }, { status: 500 });
  }
}
