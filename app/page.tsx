import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { activeThemes } from "@/lib/season";
import { Bars, brDate, Head, Kpi, Prod, TZ } from "@/lib/ui";
import { Icon } from "@/lib/icons";
import { postPhoto } from "@/lib/aiimage";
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

/** meia-noite de Brasília de N dias atrás */
function dayStart(daysAgo: number) {
  const d = new Date(Date.now() - daysAgo * 864e5);
  const ymd = d.toLocaleDateString("sv-SE", { timeZone: TZ });
  return new Date(`${ymd}T00:00:00-03:00`);
}

export default async function Home() {
  const since = new Date(Date.now() - 864e5).toISOString();
  const days = Array.from({ length: 14 }, (_, i) => 13 - i);
  const [settings, sent, clicks, blocked, queued, alerts, next, camps, ...perDay] = await Promise.all([
    db.from("settings").select("*").eq("id", 1).single(),
    db.from("sends").select("id", { count: "exact", head: true }).gte("sent_at", since).eq("status", "ok"),
    db.from("clicks").select("id", { count: "exact", head: true }).eq("bot", false).gte("clicked_at", since),
    db.from("offers").select("id", { count: "exact", head: true }).gte("created_at", since).eq("status", "blocked"),
    db.from("queue_items").select("id", { count: "exact", head: true }),
    db.from("alerts").select("*").eq("seen", false).order("created_at", { ascending: false }).limit(8),
    db.from("queue_items").select("id, offers(price, list_price, trust_score, ai_image_url, products(title, image_url, marketplace))").order("created_at").limit(6),
    db.from("campaigns").select("id, title, send_at, status").in("status", ["draft", "approved"]).gte("send_at", new Date().toISOString()).order("send_at").limit(4),
    ...days.map((d) => db.from("sends").select("id", { count: "exact", head: true }).eq("status", "ok")
      .gte("sent_at", dayStart(d).toISOString()).lt("sent_at", dayStart(d - 1).toISOString())),
  ]);
  const paused = settings.data?.paused;
  const themes = activeThemes();
  const chart = days.map((d, i) => {
    const day = dayStart(d);
    return {
      label: day.toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit" }),
      tip: day.toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit" }),
      value: perDay[i].count ?? 0,
    };
  });
  type Q = { id: string; offers: { price: number; list_price: number | null; trust_score: number | null; ai_image_url: string | null; products: { title: string; image_url: string | null; marketplace: string } } };

  return (
    <>
      <Head
        eyebrow={<><span className={`dot${paused ? " off" : ""}`} />{paused ? "Envios pausados" : "Rodando no automático"}</>}
        title="Painel"
        desc={themes.length ? <>Época agora: {themes.map((t) => <span key={t.id} className="pill acc" style={{ marginRight: 6 }}>{t.name}</span>)}</> : "Sem data comemorativa no momento"}
      >
        <form action={togglePause}><button className={paused ? "primary" : "danger"}>{paused ? "Retomar envios" : "Pausar tudo"}</button></form>
      </Head>

      <div className="kpis">
        <Kpi ico="envio" value={sent.count ?? 0} label="posts enviados nas últimas 24h" tone="tagged" />
        <Kpi ico="clique" value={clicks.count ?? 0} label="cliques nos links (24h)" />
        <Kpi ico="fila" value={queued.count ?? 0} label="produtos esperando na fila" />
        <Kpi ico="escudo" value={blocked.count ?? 0} label="golpes barrados (24h)" tone="hot" />
      </div>

      <div className="cols" style={{ marginTop: 16 }}>
        <div className="card">
          <h3>Posts enviados por dia · últimos 14 dias</h3>
          <Bars data={chart} unit="posts" />
        </div>
        <div className="card">
          <h3>Próximas campanhas</h3>
          {camps.data?.length ? (
            <div className="stack">
              {camps.data.map((c) => (
                <a key={c.id} href="/campanhas" className={`ev camp ${c.status}`} style={{ fontSize: 13, padding: "8px 10px" }}>
                  <b>{c.title}</b><br />
                  <span className="mut">{brDate(c.send_at, { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · {c.status === "draft" ? "esperando sua aprovação" : "aprovada"}</span>
                </a>
              ))}
            </div>
          ) : <p className="mut">Nenhuma campanha marcada.</p>}
          <p style={{ marginTop: 14 }}><a href="/calendario" className="row" style={{ display: "inline-flex", gap: 6 }}>Ver calendário <Icon name="seta" size={14} /></a></p>
        </div>
      </div>

      <h2>Próximos na fila</h2>
      {next.data?.length ? (
        <div className="prods">
          {(next.data as unknown as Q[]).map((q) => (
            <Prod key={q.id} p={{ id: q.id, title: q.offers.products.title, image: postPhoto(q.offers.ai_image_url, q.offers.products.image_url), price: q.offers.price, list: q.offers.list_price, store: q.offers.products.marketplace, score: q.offers.trust_score }} />
          ))}
        </div>
      ) : <div className="empty">A fila está vazia.</div>}
      <p><a href="/fila" className="row" style={{ display: "inline-flex", gap: 6 }}>Ver a fila inteira <Icon name="seta" size={14} /></a></p>

      <h2>Alertas</h2>
      {alerts.data?.length ? (
        <div className="card">
          {alerts.data.map((a) => (
            <div key={a.id} className={`alert ${a.level === "error" ? "error" : ""}`}>
              <Icon name="alerta" size={16} /><span><span className="mut">{brDate(a.created_at)}</span> · {a.message}</span>
            </div>
          ))}
          <form action={clearAlerts}><button className="sm">Marcar como vistos</button></form>
        </div>
      ) : <div className="empty">Nenhum alerta. Tudo certo.</div>}
    </>
  );
}
