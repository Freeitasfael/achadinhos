/** Volta do login da Meta. Fica atrás do login do painel (não está na lista pública do middleware) */
import { baseUrl } from "@/lib/grupo-visitas";
import { connectAccount, InstagramError, RETURN_PATH, STATE_COOKIE } from "@/lib/instagram";
import { redact } from "@/lib/text";

export const dynamic = "force-dynamic";

const back = (msg: string) => new Response(null, {
  status: 302,
  headers: {
    Location: `/instagram?msg=${encodeURIComponent(msg)}`, "cache-control": "no-store",
    "set-cookie": `${STATE_COOKIE}=; Max-Age=0; Path=${RETURN_PATH}; HttpOnly; SameSite=Lax`,
  },
});

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const saved = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${STATE_COOKIE}=([\\w-]+)`))?.[1];
  if (!saved || q.get("state") !== saved) return back("⚠️ O pedido de conexão venceu. Clique em Conectar Instagram de novo.");
  if (q.get("error")) return back(q.get("error") === "access_denied" ? "Conexão cancelada. Nada foi mudado." : "⚠️ A Meta não concluiu a conexão. Tente de novo.");
  const code = q.get("code");
  if (!code) return back("⚠️ A Meta não enviou a autorização. Tente de novo.");
  try {
    return back(`✅ Conectado: ${(await connectAccount(code, baseUrl(req) + RETURN_PATH)).map((u) => `@${u}`).join(", ")}.`);
  } catch (e) {
    const msg = redact((e as Error).message);
    console.log("[instagram] conexão falhou:", msg);
    if (e instanceof InstagramError && !e.fromMeta) return back(`⚠️ Não conectou: ${msg}.`);
    // o motivo da Meta vem em inglês: vai junto, para ajudar no suporte
    return back(`⚠️ A Meta não concluiu a conexão. Tente de novo; se repetir, confira os números, a chave secreta e os endereços do app. (Motivo: ${msg})`);
  }
}
