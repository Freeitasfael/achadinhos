import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { joinWhatsAppGroup, listWhatsAppGroups } from "@/lib/senders";
import { redirect } from "next/navigation";
import { MODES, type RadarMode } from "@/lib/radar";
import { Head, STORE, TZ } from "@/lib/ui";
import { brl } from "@/lib/text";
export const dynamic = "force-dynamic";

async function follow(form: FormData) {
  "use server";
  const jid = String(form.get("jid"));
  const mode = String(form.get("mode")) as RadarMode;
  await db.from("radar_groups").upsert({
    jid, name: String(form.get("name") || "") || null, active: form.get("active") === "on",
    mode: mode in MODES ? mode : "produto", auto: form.get("auto") === "on",
  });
  revalidatePath("/radar");
}
/** Código do convite: "https://chat.whatsapp.com/AbC123..." → "AbC123..." */
function inviteCode(s: string): string | null {
  return s.trim().match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,40})/)?.[1] ?? null;
}
const JOIN_PER_DAY = 5; // entrar em muitos grupos de uma vez chama a atenção do WhatsApp
async function joinGroup(form: FormData) {
  "use server";
  const back = (k: string, v: string) => redirect(`/radar?${k}=${encodeURIComponent(v)}#entrar`);
  const code = inviteCode(String(form.get("link") || ""));
  if (!code) back("erroGrupo", "Cole o link de convite do grupo (https://chat.whatsapp.com/...).");
  const { count } = await db.from("radar_groups").select("jid", { count: "exact", head: true }).gte("created_at", new Date(Date.now() - 864e5).toISOString());
  if ((count ?? 0) >= JOIN_PER_DAY) back("erroGrupo", `Limite de ${JOIN_PER_DAY} grupos novos por dia (para proteger o número). Tente amanhã.`);
  let g: { id: string; subject: string } | null = null;
  try { g = await joinWhatsAppGroup(code!); } catch (e) { back("erroGrupo", "Não deu para entrar: " + (e as Error).message); }
  await db.from("radar_groups").upsert({ jid: g!.id, name: g!.subject, active: true, mode: "produto", auto: false });
  back("okGrupo", `Entrou e já está seguindo: ${g!.subject}`);
}
async function unfollow(form: FormData) {
  "use server";
  await db.from("radar_groups").delete().eq("jid", String(form.get("jid")));
  revalidatePath("/radar");
}
async function copy(form: FormData) {
  "use server";
  const mode = String(form.get("mode"));
  await db.from("radar_posts").update({ status: "pendente", error: null, ...(mode in MODES ? { mode } : {}) })
    .eq("id", String(form.get("id"))).in("status", ["novo", "erro", "ignorado"]);
  revalidatePath("/radar");
}
async function ignore(form: FormData) {
  "use server";
  await db.from("radar_posts").update({ status: "ignorado" }).eq("id", String(form.get("id"))).in("status", ["novo", "erro"]);
  revalidatePath("/radar");
}

const ST: Record<string, [string, string]> = {
  novo: ["Novo", "pill"], pendente: ["Copiando…", "pill warn"], copiado: ["Na sua fila ✓", "pill ok"], ignorado: ["Ignorado", "pill mut"], erro: ["Não deu", "pill bad"],
};

export default async function Radar({ searchParams }: { searchParams: Promise<{ grupo?: string; okGrupo?: string; erroGrupo?: string }> }) {
  const sp = await searchParams;
  const { grupo } = sp;
  const since7 = new Date(Date.now() - 7 * 864e5).toISOString();
  const [{ data: followed }, { data: ours }, waGroups, { data: posts }, { data: week }] = await Promise.all([
    db.from("radar_groups").select("*").order("created_at"),
    db.from("groups").select("external_id"),
    listWhatsAppGroups().catch(() => null),
    (() => { let q = db.from("radar_posts").select("*").gte("created_at", new Date(Date.now() - 3 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(120); if (grupo) q = q.eq("group_jid", grupo); return q; })(),
    db.from("radar_posts").select("group_jid, store, created_at, status").gte("created_at", since7).limit(5000),
  ]);
  const ourJids = new Set((ours || []).map((g) => g.external_id));
  const fmap = new Map((followed || []).map((g) => [g.jid, g]));
  const others = (waGroups || []).filter((g) => !ourJids.has(g.id));
  const name = (jid: string) => fmap.get(jid)?.name || waGroups?.find((g) => g.id === jid)?.subject || "grupo";

  // o que os concorrentes fazem (7 dias)
  const w = week || [];
  const perGroup = new Map<string, number>(); const perStore = new Map<string, number>(); const perHour = new Array(24).fill(0);
  for (const p of w) {
    perGroup.set(p.group_jid, (perGroup.get(p.group_jid) ?? 0) + 1);
    if (p.store) perStore.set(p.store, (perStore.get(p.store) ?? 0) + 1);
    perHour[Number(new Date(p.created_at).toLocaleString("en-US", { timeZone: TZ, hour: "2-digit", hour12: false })) % 24]++;
  }
  const topHours = perHour.map((n, h) => [h, n]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);

  return (
    <>
      <Head eyebrow="Grupo" title="Radar de concorrentes" desc="Veja o que os outros grupos de ofertas estão postando e copie para a sua fila, já com o seu link." />

      <div className="card" style={{ marginBottom: 16 }}>
        <p style={{ margin: 0 }}><b>Como funciona:</b> entre com o número do robô nos grupos que você quer acompanhar (pelo celular, com o link de convite). Eles aparecem abaixo:
          escolha os que quer seguir e o que copiar. O robô só <b>lê</b> esses grupos — nunca escreve neles.</p>
        <p className="mut" style={{ margin: "8px 0 0" }}>O que você copia entra na <b>sua fila</b> com o seu link de afiliado e passa pelo antigolpe. O ritmo de envio continua o mesmo.
          Com “copiar sozinho” ligado, todo post com link de loja daquele grupo vai para a fila.</p>
      </div>

      <form id="entrar" action={joinGroup} className="card" style={{ marginBottom: 16, display: "grid", gap: 8 }}>
        <b>➕ Entrar num grupo e seguir</b>
        <span className="mut">Cole o link de convite de um grupo de ofertas: o robô entra, passa a seguir e começa a ler os cupons e produtos. Ele só lê — nunca escreve lá.
          Até {JOIN_PER_DAY} grupos novos por dia, para proteger o número.</span>
        <div className="row"><input name="link" required placeholder="https://chat.whatsapp.com/..." style={{ flex: "1 1 320px" }} /><button className="primary">Entrar e seguir</button></div>
        {sp.okGrupo && <span className="ok">{sp.okGrupo}</span>}
        {sp.erroGrupo && <span className="bad">{sp.erroGrupo}</span>}
      </form>

      <h2>Grupos</h2>
      {waGroups === null && <div className="empty">O WhatsApp não está conectado agora; não dá para listar os grupos.</div>}
      {waGroups && !others.length && !followed?.length && <div className="empty">O robô ainda não está em nenhum grupo que não seja seu.</div>}
      <div className="prods">
        {[...new Map([...others.map((g) => [g.id, g.subject] as const), ...(followed || []).map((f) => [f.jid, f.name] as const)]).entries()].map(([jid, subject]) => {
          const f = fmap.get(jid);
          return (
            <form key={jid} action={follow} className="cupom" style={{ borderStyle: "solid" }}>
              <input type="hidden" name="jid" value={jid} /><input type="hidden" name="name" value={subject ?? ""} />
              <div className="row" style={{ justifyContent: "space-between" }}>
                <b>{subject || "grupo"}</b>
                <span className={f?.active ? "pill ok" : "pill mut"}>{f ? (f.active ? "seguindo" : "pausado") : "não segue"}</span>
              </div>
              {f && <span className="mut" style={{ fontSize: 12 }}>{perGroup.get(jid) ?? 0} posts com link nos últimos 7 dias · <a href={`/radar?grupo=${encodeURIComponent(jid)}`}>ver só este</a></span>}
              <label style={{ flexDirection: "row", alignItems: "center" }}><input type="checkbox" name="active" defaultChecked={f ? f.active : true} /> seguir este grupo</label>
              <label>O que copiar
                <select name="mode" defaultValue={f?.mode ?? "produto"}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </label>
              <label style={{ flexDirection: "row", alignItems: "center" }}><input type="checkbox" name="auto" defaultChecked={!!f?.auto} /> copiar sozinho para a minha fila</label>
              <div className="row"><button className="sm primary">{f ? "Salvar" : "Seguir"}</button>{f && <button className="sm ghost" formAction={unfollow}>Parar de seguir</button>}</div>
            </form>
          );
        })}
      </div>

      {w.length > 0 && (
        <>
          <h2>O que eles postam (7 dias)</h2>
          <div className="kpis" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
            <div className="card kpi"><div className="big">{w.length}</div><div className="lbl">posts com link</div></div>
            <div className="card kpi"><div className="big" style={{ fontSize: 18 }}>{[...perStore.entries()].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${STORE[s]} ${Math.round((n / w.length) * 100)}%`).join(" · ")}</div><div className="lbl">lojas</div></div>
            <div className="card kpi"><div className="big" style={{ fontSize: 18 }}>{topHours.map(([h]) => `${h}h`).join(", ") || "—"}</div><div className="lbl">horários em que mais postam</div></div>
          </div>
        </>
      )}

      <h2>Últimos posts {grupo ? `de ${name(grupo)}` : ""} {grupo && <a className="mut" style={{ fontSize: 14 }} href="/radar">(ver todos)</a>}</h2>
      {!posts?.length && <div className="empty">Nada ainda. Assim que os grupos seguidos postarem ofertas com link, elas aparecem aqui.</div>}
      <div className="prods">
        {(posts || []).map((p) => (
          <div key={p.id} className="cupom" style={{ borderStyle: "solid" }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <b className={`st-${p.store}`}>{STORE[p.store] ?? p.store}</b><span className={ST[p.status]?.[1]}>{ST[p.status]?.[0]}</span>
            </div>
            <span className="mut" style={{ fontSize: 12 }}>{name(p.group_jid)} · {new Date(p.created_at).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
            {p.image_url && <img src={p.image_url} alt="" style={{ width: "100%", maxHeight: 180, objectFit: "cover", borderRadius: 8 }} />}
            <b>{p.title}</b>
            {p.price && <span>{brl(Number(p.price))}{p.list_price ? <span className="mut"> · antes {brl(Number(p.list_price))}</span> : null}</span>}
            <details><summary className="mut">Texto deles</summary><pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{p.text}</pre></details>
            {p.error && <span className="bad" style={{ fontSize: 13 }}>{p.error}</span>}
            {["novo", "erro", "ignorado"].includes(p.status) && (
              <form action={copy} style={{ display: "grid", gap: 6, marginTop: "auto" }}>
                <input type="hidden" name="id" value={p.id} />
                <select name="mode" defaultValue={p.mode ?? "produto"}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <div className="row"><button className="sm primary">Copiar para a minha fila</button>{p.status !== "ignorado" && <button className="sm ghost" formAction={ignore}>Ignorar</button>}</div>
              </form>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
