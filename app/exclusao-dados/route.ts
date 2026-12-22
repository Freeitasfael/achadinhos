/** Onde a pessoa confere o pedido de exclusão feito pelo Instagram (o link com o código é devolvido à Meta) */
import { db } from "@/lib/db";
import { publicPage } from "@/lib/public-page";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("codigo") ?? "";
  if (!/^[a-f0-9]{16}$/.test(code)) {
    return publicPage("Exclusão de dados", `<p>Para apagar os seus dados, siga os passos da <a href="/privacidade#apagar">política de privacidade</a>.</p>`);
  }
  const { data, error } = await db.from("ig_deletions").select("done_at").eq("code", code).maybeSingle();
  if (error) return publicPage("Exclusão de dados", "<p>Não conseguimos consultar agora. Tente de novo em alguns minutos.</p>", 503);
  if (!data) return publicPage("Exclusão de dados", "<p>Não encontramos um pedido com esse código. Confira se o link está completo.</p>", 404);
  const day = new Date(data.done_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return publicPage("Exclusão de dados", `<p><b>Pedido concluído em ${day}.</b> Os dados da sua conta do Instagram foram apagados do nosso sistema.</p><p class="mut">Código: ${code}</p>`);
}
