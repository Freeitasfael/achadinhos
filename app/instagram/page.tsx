import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { baseUrl } from "@/lib/grupo-visitas";
import { authorizeUrl, RETURN_PATH, STATE_COOKIE } from "@/lib/instagram";
import { getKey, keyStatus, setKey } from "@/lib/keys";
import { brDate, Head } from "@/lib/ui";
export const dynamic = "force-dynamic";

const back = (msg: string) => redirect("/instagram?msg=" + encodeURIComponent(msg));
const siteUrl = async () => baseUrl({ headers: await headers(), url: "http://localhost" } as Request);

async function save(form: FormData) {
  "use server";
  const val = (n: string) => String(form.get(n) ?? "").trim();
  const id = val("INSTAGRAM_APP_ID"), config = val("INSTAGRAM_CONFIG_ID"), mail = val("CONTACT_EMAIL"), secret = val("INSTAGRAM_APP_SECRET");
  if (id && !/^\d{5,}$/.test(id)) back("⚠️ O ID do app tem só números. Confira se não trocou com a chave secreta.");
  if (config && !/^\d{5,}$/.test(config)) back("⚠️ A identificação da configuração tem só números.");
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) back("⚠️ Confira o e-mail de contato.");
  await setKey("INSTAGRAM_APP_ID", id);
  await setKey("INSTAGRAM_CONFIG_ID", config);
  await setKey("CONTACT_EMAIL", mail);
  if (secret) await setKey("INSTAGRAM_APP_SECRET", secret); // em branco = mantém a que já está
  back("Salvo.");
}

async function connect() {
  "use server";
  const [appId, configId, secret] = await Promise.all([getKey("INSTAGRAM_APP_ID"), getKey("INSTAGRAM_CONFIG_ID"), getKey("INSTAGRAM_APP_SECRET")]);
  if (!appId || !configId || !secret) back("⚠️ Primeiro salve os dois números e a chave secreta do app.");
  const state = crypto.randomBytes(24).toString("base64url");
  (await cookies()).set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", path: RETURN_PATH, maxAge: 3600, secure: process.env.NODE_ENV === "production" });
  redirect(authorizeUrl(appId!, configId!, (await siteUrl()) + RETURN_PATH, state));
}

async function disconnect(id: string) {
  "use server";
  const { error } = await db.from("ig_accounts").delete().eq("ig_user_id", id);
  back(error ? "⚠️ Não deu para desconectar. Tente de novo." : "Conta desconectada. O acesso guardado foi apagado.");
}

type Account = { ig_user_id: string; username: string; status: string; token_expires_at: string | null; connected_at: string };

export default async function Instagram({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const [st, site, { data, error }] = await Promise.all([
    keyStatus(), siteUrl(),
    db.from("ig_accounts").select("ig_user_id, username, status, token_expires_at, connected_at").order("connected_at"),
  ]);
  const accounts = (data || []) as Account[];
  const hasSecret = st.INSTAGRAM_APP_SECRET.source !== "nenhum";
  const ready = hasSecret && [st.INSTAGRAM_APP_ID, st.INSTAGRAM_CONFIG_ID].every((k) => k.source !== "nenhum");
  const urls: [string, string][] = [
    ["URL de redirecionamento (volta do login)", RETURN_PATH],
    ["Desautorizar URL de retorno de chamada (acesso retirado)", "/api/instagram/desautorizar"],
    ["URL de solicitação de exclusão de dados", "/api/instagram/exclusao-dados"],
    ["Política de privacidade", "/privacidade"],
    ["Termos de uso", "/termos"],
  ];

  return (
    <>
      <Head eyebrow="Grupo" title="Instagram" desc="Conecte a conta que vai divulgar o grupo. Por enquanto só conecta: nada é publicado." />
      {msg && <div className="card" role="status" style={{ marginBottom: 12 }}>{msg}</div>}

      <div className="card" style={{ display: "grid", gap: 12, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>Conta</h2>
        {error && <span className="bad">Não deu para carregar as contas. Atualize a página em instantes.</span>}
        {accounts.map((a) => (
          <div key={a.ig_user_id} className="row" style={{ justifyContent: "space-between", gap: 12 }}>
            <div>
              <b style={{ overflowWrap: "anywhere" }}>@{a.username}</b>{" "}
              {a.status === "ok" ? <span className="pill ok">Conectada</span> : <span className="pill bad">Precisa reconectar</span>}
              <div className="mut">{a.status === "ok"
                ? `${a.token_expires_at ? `Acesso até ${brDate(a.token_expires_at, { day: "2-digit", month: "2-digit", year: "numeric" })}` : "Acesso sem prazo"}. O robô confere todo dia.`
                : "O acesso venceu ou foi recusado. Conecte de novo."}</div>
            </div>
            <form action={disconnect.bind(null, a.ig_user_id)}><button className="sm ghost">Desconectar</button></form>
          </div>
        ))}
        {!error && !accounts.length && <span className="mut">{ready ? "Nenhuma conta conectada." : "Antes de conectar, siga os passos abaixo para criar o app na Meta."}</span>}
        {ready && <form action={connect}><button className={accounts.some((a) => a.status === "ok") ? "" : "primary"}>{accounts.length ? "Conectar de novo ou outra conta" : "Conectar Instagram"}</button></form>}
      </div>

      <div className="card" style={{ display: "grid", gap: 12 }}>
        <h2 style={{ margin: 0 }}>App da Meta</h2>
        <p className="mut" style={{ margin: 0 }}>Só precisa fazer uma vez. A conta do Instagram tem que ser profissional (empresa ou criador de conteúdo). Não precisa de Página do Facebook.</p>
        <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8 }}>
          <li>Em <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com/apps</a>, crie um app em um portfólio empresarial e escolha o caso de uso <b>Gerenciar mensagens e conteúdo no Instagram</b>.</li>
          <li>Em <b>Configuração da API com login unificado</b>, crie a configuração só com as permissões <b>instagram_basic</b> e <b>instagram_content_publish</b>. Copie o número <b>Identificação da configuração</b>.</li>
          <li>Copie os três primeiros endereços abaixo para <b>Login do Facebook para Empresas → Configurações</b>. A política de privacidade e os termos vão em <b>Configurações do app → Básico</b>.</li>
          <li>Ainda em <b>Básico</b>, copie o <b>ID do aplicativo</b> e a <b>Chave secreta do aplicativo</b> para os campos abaixo e salve.</li>
        </ol>
        <div style={{ display: "grid", gap: 8 }}>
          {urls.map(([label, path]) => <label key={path}>{label}<input readOnly value={site + path} /></label>)}
        </div>
        <form action={save} style={{ display: "grid", gap: 12 }}>
          <label>ID do aplicativo<input name="INSTAGRAM_APP_ID" inputMode="numeric" defaultValue={st.INSTAGRAM_APP_ID.value ?? ""} autoComplete="off" /></label>
          <label>Identificação da configuração<input name="INSTAGRAM_CONFIG_ID" inputMode="numeric" defaultValue={st.INSTAGRAM_CONFIG_ID.value ?? ""} autoComplete="off" /></label>
          <label>Chave secreta do aplicativo<input name="INSTAGRAM_APP_SECRET" type="password" autoComplete="off"
            placeholder={hasSecret ? `configurada ${st.INSTAGRAM_APP_SECRET.hint ?? ""} — deixe em branco para manter` : "cole a chave secreta"} /></label>
          <label>E-mail de contato<input name="CONTACT_EMAIL" type="email" defaultValue={st.CONTACT_EMAIL.value ?? ""} placeholder="ex.: contato@seusite.com.br" />
            <span className="mut">Fica público na política de privacidade. Se preferir, use um e-mail só para isso.</span></label>
          <div><button className={ready ? "" : "primary"}>Salvar</button></div>
        </form>
      </div>
    </>
  );
}
