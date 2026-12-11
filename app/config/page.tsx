import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getSettings, MIN_INTERVAL_MIN, nicheText, parseNicheText } from "@/lib/settings";
import { achadoConfig, autoPeak, MIN_CLICKS } from "@/lib/achado";
export const dynamic = "force-dynamic";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

async function saveGeneral(form: FormData) {
  "use server";
  const minScore = Math.round(Number(form.get("min_score")));
  if (!(minScore >= 0 && minScore <= 100)) redirect("/config?erro=" + encodeURIComponent("Score mínimo deve ser de 0 a 100."));
  const nk = parseNicheText(String(form.get("keywords") || ""));
  if (!Object.keys(nk).length) redirect("/config?erro=" + encodeURIComponent("Coloque pelo menos um nicho no formato  nicho: palavra, palavra"));
  const pct = Number(String(form.get("commission_pct") || "").replace(",", "."));
  if (!(pct > 0 && pct <= 50)) redirect("/config?erro=" + encodeURIComponent("Comissão padrão deve ser de 0,1 a 50%."));
  const { error } = await db.from("settings")
    .update({ min_score: minScore, niche_keywords: nk, default_commission_pct: pct, updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) redirect("/config?erro=" + encodeURIComponent(error.message));
  revalidatePath("/config");
  redirect("/config?ok=1");
}

async function saveAchado(form: FormData) {
  "use server";
  const hour = String(form.get("hour") || "");
  const { error } = await db.from("settings")
    .update({ achado_on: form.get("on") === "on", achado_hour: hour ? Number(hour) : null }).eq("id", 1);
  if (error) redirect("/config?erro=" + encodeURIComponent(error.message));
  revalidatePath("/config");
  redirect("/config?ok=1");
}

async function saveQueue(form: FormData) {
  "use server";
  const min = Number(form.get("min")), max = Number(form.get("max"));
  const from = String(form.get("from")), to = String(form.get("to"));
  const fail = (m: string) => redirect("/config?erro=" + encodeURIComponent(m));
  if (!(min >= MIN_INTERVAL_MIN)) fail(`Intervalo mínimo é de ${MIN_INTERVAL_MIN} min entre posts (proteção contra ban do número).`);
  if (!(max >= min)) fail("O intervalo máximo precisa ser maior ou igual ao mínimo.");
  if (!HHMM.test(from) || !HHMM.test(to) || from >= to) fail("Horário inválido: use HH:MM e início antes do fim.");
  const { error } = await db.from("queues").update({
    min_interval_sec: Math.round(min * 60), max_interval_sec: Math.round(max * 60),
    active_from: from, active_to: to, niche: String(form.get("niche") || "") || null,
    active: form.get("active") === "on",
  }).eq("id", String(form.get("id")));
  if (error) fail(error.message);
  revalidatePath("/config");
  redirect("/config?ok=1");
}

export default async function Config({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const sp = await searchParams;
  const [cfg, { data: queues }, achado, peak, { data: lastAchado }] = await Promise.all([
    getSettings(), db.from("queues").select("*").order("name"), achadoConfig(), autoPeak(),
    db.from("sends").select("sent_at, offer_id, offers(products(title))").eq("highlight", true).order("sent_at", { ascending: false }).limit(1),
  ]);
  const la = lastAchado?.[0] as unknown as { sent_at: string; offer_id: string; offers: { products: { title: string } | null } | null } | undefined;
  const { data: laLinks } = la ? await db.from("short_links").select("code").eq("offer_id", la.offer_id) : { data: [] };
  const { count: laClicks } = laLinks?.length
    ? await db.from("clicks").select("id", { count: "exact", head: true }).eq("bot", false).in("code", laLinks.map((l) => l.code))
    : { count: 0 };
  const niches = Object.keys(cfg.nicheKeywords);
  return (
    <>
      <h1>Configurações</h1>
      {sp.erro && <div className="card bad" style={{ marginBottom: 14 }}>{sp.erro}</div>}
      {sp.ok && <div className="card ok" style={{ marginBottom: 14 }}>Salvo. O worker usa na próxima coleta/envio.</div>}

      <form action={saveGeneral} className="card" style={{ display: "grid", gap: 12 }}>
        <label>
          <b>Score antigolpe mínimo</b>
          <div className="mut">Ofertas abaixo disso não vão para a fila. 70 é um bom equilíbrio.</div>
          <input name="min_score" type="number" min={0} max={100} defaultValue={cfg.minScore} style={{ width: 100 }} />
        </label>
        <label>
          <b>Comissão padrão (%)</b>
          <div className="mut">Quando a fila tem vários produtos do mesmo tipo, fica só o que rende mais comissão (preço × %).
            A Shopee informa a % de cada produto; para Mercado Livre e Amazon vale este número. Veja o valor certo no portal de afiliados.</div>
          <input name="commission_pct" type="number" min={0.1} max={50} step="0.1" defaultValue={cfg.defaultCommissionPct} style={{ width: 100 }} />
        </label>
        <label>
          <b>Palavras-chave por nicho</b>
          <div className="mut">Uma linha por nicho: <code>nicho: palavra, palavra</code>. Na Shopee cada palavra vira uma busca;
            no Mercado Livre e na Amazon o nicho é escolhido pelo título. Uma fila com o mesmo nicho recebe essas ofertas.</div>
          <textarea name="keywords" rows={8} defaultValue={nicheText(cfg.nicheKeywords)} style={{ width: "100%" }} />
        </label>
        <div><button className="primary">Salvar</button></div>
      </form>

      <h2>Achado do dia</h2>
      <form action={saveAchado} className="card" style={{ display: "grid", gap: 12 }}>
        <div className="mut">1 vez por dia, no horário em que o grupo mais clica, o post da vez vira o <b>🏆 ACHADO DO DIA</b>:
          o produto de melhor nota com pelo menos 20% de desconto. Não é post a mais: ocupa a vez de um post normal.</div>
        <label><input name="on" type="checkbox" defaultChecked={achado.on} /> ligado</label>
        <label>
          <b>Horário</b>
          <div className="mut">
            {peak.clicks >= MIN_CLICKS
              ? `Automático: ${peak.hour}h é a hora com mais cliques nos últimos 14 dias (${peak.clicks} cliques).`
              : `Automático: ${peak.hour}h por enquanto. Com ${MIN_CLICKS} cliques em 14 dias (hoje ${peak.clicks}) passa a seguir a hora com mais cliques.`}
          </div>
          <select name="hour" defaultValue={achado.hour ?? ""}>
            <option value="">automático ({peak.hour}h)</option>
            {Array.from({ length: 14 }, (_, i) => i + 8).map((h) => <option key={h} value={h}>{h}h</option>)}
          </select>
        </label>
        {la && <div className="mut">Último: {new Date(la.sent_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
          {" · "}{la.offers?.products?.title?.slice(0, 60)} · {laClicks ?? 0} cliques</div>}
        <div><button className="primary">Salvar</button></div>
      </form>

      <h2>Filas: horários e intervalos</h2>
      <p className="mut">Intervalo sorteado entre o mínimo e o máximo a cada post. Mínimo de {MIN_INTERVAL_MIN} min (proteção contra ban).</p>
      <table>
        <thead><tr><th>Fila</th><th>Nicho</th><th>Intervalo (min)</th><th>Horário</th><th>Ativa</th><th></th></tr></thead>
        <tbody>{queues?.map((q) => (
          <tr key={q.id}><td colSpan={6} style={{ padding: 0 }}>
            <form action={saveQueue} style={{ display: "flex", gap: 8, alignItems: "center", padding: 10, flexWrap: "wrap" }}>
              <input type="hidden" name="id" value={q.id} />
              <b style={{ minWidth: 120 }}>{q.name}</b>
              <select name="niche" defaultValue={q.niche || ""}>
                <option value="">todos</option>
                {[...new Set([...niches, ...(q.niche ? [q.niche] : [])])].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <input name="min" type="number" min={MIN_INTERVAL_MIN} step="1" defaultValue={q.min_interval_sec / 60} style={{ width: 70 }} /> a
              <input name="max" type="number" min={MIN_INTERVAL_MIN} step="1" defaultValue={q.max_interval_sec / 60} style={{ width: 70 }} />
              <input name="from" type="time" defaultValue={q.active_from.slice(0, 5)} /> às
              <input name="to" type="time" defaultValue={q.active_to.slice(0, 5)} />
              <label><input name="active" type="checkbox" defaultChecked={q.active} /> ativa</label>
              <button>Salvar</button>
            </form>
          </td></tr>
        ))}</tbody>
      </table>
    </>
  );
}
