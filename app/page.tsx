import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
export const dynamic = "force-dynamic";

async function togglePause() {
  "use server";
  const { data } = await db.from("settings").select("paused").eq("id", 1).single();
  await db.from("settings").update({ paused: !data?.paused }).eq("id", 1);
  revalidatePath("/");
}
async function clearAlerts() {
  "use server";
  await db.from("alerts").update({ seen: true }).eq("seen", false);
  revalidatePath("/");
}

export default async function Home() {
  const since = new Date(Date.now() - 864e5).toISOString();
  const [settings, sent, clicks, blocked, queued, alerts] = await Promise.all([
    db.from("settings").select("*").eq("id", 1).single(),
    db.from("sends").select("id", { count: "exact", head: true }).gte("sent_at", since).eq("status", "ok"),
    db.from("clicks").select("id", { count: "exact", head: true }).gte("clicked_at", since),
    db.from("offers").select("id", { count: "exact", head: true }).gte("created_at", since).eq("status", "blocked"),
    db.from("queue_items").select("id", { count: "exact", head: true }),
    db.from("alerts").select("*").eq("seen", false).order("created_at", { ascending: false }).limit(20),
  ]);
  const paused = settings.data?.paused;
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1>{paused ? "⏸️ Pausado" : "🟢 Rodando no automático"}</h1>
        <form action={togglePause}><button className={paused ? "primary" : "danger"}>{paused ? "Retomar" : "Pausar tudo"}</button></form>
      </div>
      <div className="grid">
        <div className="card"><div className="big">{sent.count ?? 0}</div><div className="mut">posts enviados (24h)</div></div>
        <div className="card"><div className="big">{clicks.count ?? 0}</div><div className="mut">cliques (24h)</div></div>
        <div className="card"><div className="big">{queued.count ?? 0}</div><div className="mut">na fila</div></div>
        <div className="card"><div className="big bad">{blocked.count ?? 0}</div><div className="mut">golpes barrados (24h)</div></div>
      </div>
      <h2>Alertas</h2>
      {alerts.data?.length ? (
        <div className="card">
          {alerts.data.map((a) => <p key={a.id} className={a.level === "error" ? "bad" : ""}>{new Date(a.created_at).toLocaleString("pt-BR")} — {a.message}</p>)}
          <form action={clearAlerts}><button>Marcar como vistos</button></form>
        </div>
      ) : <p className="mut">Nenhum alerta. Tudo certo ✅</p>}
    </>
  );
}
