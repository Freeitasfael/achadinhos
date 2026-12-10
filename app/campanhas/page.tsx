import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { activeThemes } from "@/lib/season";
export const dynamic = "force-dynamic";

const TZ = "America/Sao_Paulo";
const STATUS: Record<string, [string, string]> = {
  draft: ["Rascunho: esperando você aprovar", "pill"],
  approved: ["Aprovada: sai no horário", "pill ok"],
  sending: ["Enviando…", "pill"],
  sent: ["Enviada", "pill ok"],
  canceled: ["Cancelada", "pill mut"],
  error: ["Falhou", "pill bad"],
};

/** "2026-12-11T19:00" no horário de Brasília → ISO */
function brToIso(local: string) { return new Date(`${local}:00-03:00`).toISOString(); }
function isoToBr(iso: string) {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  return p.replace(" ", "T");
}

async function save(form: FormData) {
  "use server";
  const id = String(form.get("id") || "");
  const row = {
    title: String(form.get("title") || "").trim().slice(0, 80) || "Campanha",
    body: String(form.get("body") || "").trim().slice(0, 1000),
    send_at: brToIso(String(form.get("send_at"))),
  };
  if (row.body.length < 5) return;
  // editar volta para rascunho: o que foi aprovado é exatamente o que sai
  if (id) await db.from("campaigns").update({ ...row, status: "draft" }).eq("id", id).in("status", ["draft", "approved", "canceled", "error"]);
  else await db.from("campaigns").insert(row);
  revalidatePath("/campanhas");
}
async function setStatus(form: FormData) {
  "use server";
  const to = String(form.get("to"));
  const from = to === "approved" ? ["draft"] : to === "canceled" ? ["draft", "approved"] : ["canceled", "error", "approved"];
  await db.from("campaigns").update({ status: to }).eq("id", String(form.get("id"))).in("status", from);
  revalidatePath("/campanhas");
}

// botão com formAction não pode ter name/value (o Next troca o name), então cada ação fixa o destino
async function approve(form: FormData) { "use server"; form.set("to", "approved"); await setStatus(form); }
async function cancel(form: FormData) { "use server"; form.set("to", "canceled"); await setStatus(form); }
async function toDraft(form: FormData) { "use server"; form.set("to", "draft"); await setStatus(form); }

export default async function Campanhas() {
  const { data: rows } = await db.from("campaigns").select("*").order("send_at").limit(60);
  const themes = activeThemes().map((t) => t.name).join(", ") || "nenhum tema agora";
  const now = Date.now();
  const next = (rows || []).filter((r) => new Date(r.send_at).getTime() > now - 864e5 || !["sent", "canceled"].includes(r.status));
  const old = (rows || []).filter((r) => !next.includes(r));
  const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <h1>Campanhas e avisos</h1>
      <p className="mut">
        Mensagens que não são oferta: aquecimento de datas (12.12, Natal…), cupons e avisos. Nada sai sem você aprovar.
        Elas vão para os mesmos grupos que recebem as ofertas. Temas da estação agora: <b>{themes}</b>.
      </p>

      {next.map((c) => (
        <form key={c.id} action={save} className="card" style={{ marginTop: 14, display: "grid", gap: 8 }}>
          <input type="hidden" name="id" value={c.id} />
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <input name="title" defaultValue={c.title} style={{ flex: "1 1 220px", fontWeight: 600 }} />
            <input name="send_at" type="datetime-local" defaultValue={isoToBr(c.send_at)} required />
            <span className={STATUS[c.status]?.[1]}>{STATUS[c.status]?.[0] ?? c.status}</span>
          </div>
          <textarea name="body" defaultValue={c.body} rows={6} style={{ width: "100%" }} />
          {c.error && <p className="bad" style={{ margin: 0 }}>{c.error}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {["draft", "approved", "canceled", "error"].includes(c.status) && <button>Salvar texto e horário</button>}
            {c.status === "draft" && <button className="primary" formAction={approve}>✅ Aprovar</button>}
            {["draft", "approved"].includes(c.status) && <button formAction={cancel}>Cancelar</button>}
            {["canceled", "error", "approved"].includes(c.status) && <button formAction={toDraft}>Voltar para rascunho</button>}
          </div>
          <p className="mut" style={{ margin: 0 }}>Sai {fmt(c.send_at)}{c.sent_at ? ` · enviada ${fmt(c.sent_at)}` : ""}. Editar o texto volta para rascunho.</p>
        </form>
      ))}

      <h2>Nova mensagem</h2>
      <form action={save} className="card" style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input name="title" placeholder="Nome interno, ex.: Natal – presentes até R$ 50" style={{ flex: "1 1 260px" }} />
          <input name="send_at" type="datetime-local" required />
        </div>
        <textarea name="body" rows={5} placeholder="Texto que vai para o grupo" required minLength={5} />
        <div><button className="primary">Criar rascunho</button></div>
      </form>

      {old.length > 0 && (
        <details style={{ marginTop: 20 }}>
          <summary className="mut">Histórico ({old.length})</summary>
          <table><tbody>{old.map((c) => (
            <tr key={c.id}><td>{c.title}</td><td className="mut">{fmt(c.send_at)}</td><td><span className={STATUS[c.status]?.[1]}>{STATUS[c.status]?.[0]}</span></td></tr>
          ))}</tbody></table>
        </details>
      )}
    </>
  );
}
