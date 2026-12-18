import { db, fetchAll } from "@/lib/db";
import { Icon } from "@/lib/icons";
import { groupBy, offerGroups, offerStats } from "@/lib/perf";
import { porOrigem, type GrupoEvento } from "@/lib/origem";
import { formatPhone } from "@/lib/track";
import { BOOST, currentPoll } from "@/lib/poll";
import { Bars, brDate, Head, Kpi, STORE, TZ } from "@/lib/ui";
export const dynamic = "force-dynamic";

const DAYS = 14;
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const hourOf = (iso: string) => Number(new Date(iso).toLocaleString("en-US", { timeZone: TZ, hour: "2-digit", hour12: false })) % 24;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const ratio = (c: number, p: number) => (p ? (c / p).toFixed(2).replace(".", ",") : "–");

function Space({ w }: { w: number }) {
  if (w >= 1.15) return <span className="pill ok">mais espaço ×{w.toFixed(1).replace(".", ",")}</span>;
  if (w <= 0.85) return <span className="pill bad">menos espaço ×{w.toFixed(1).replace(".", ",")}</span>;
  return <span className="pill">normal</span>;
}

export default async function Desempenho() {
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
  type C = { clicked_at: string; group_id: string | null; visitor: string | null; device: string | null; city: string | null; region: string | null };
  type I = { group_id: string; jid: string; phone: string | null; kind: string; at: string };
  const since30 = new Date(Date.now() - 30 * 86400_000).toISOString();
  const since7 = new Date(Date.now() - 7 * 86400_000).toISOString();
  const [clicks, inter, offers, weights, groups, members, poll, pagina] = await Promise.all([
    fetchAll<C>(() => db.from("clicks").select("clicked_at, group_id, visitor, device, city, region").eq("bot", false).gte("clicked_at", since).order("id")),
    fetchAll<I>(() => db.from("interactions").select("group_id, jid, phone, kind, at").gte("at", since).order("id")),
    offerStats(DAYS),
    db.from("perf_weights").select("*"),
    offerGroups(),
    db.from("members").select("group_id, jid, phone, name"),
    currentPoll().catch(() => null),
    fetchAll<GrupoEvento>(() => db.from("grupo_visitas").select("at, kind, origem, visitor").eq("bot", false).gte("at", since30).order("id")).catch(() => [] as GrupoEvento[]),
  ]);
  const origens = [{ t: "Últimos 7 dias", rows: porOrigem(pagina, since7) }, { t: "Últimos 30 dias", rows: porOrigem(pagina, since30) }];
  const gName = new Map(groups.map((g) => [g.id, g.name || "grupo"]));
  const w = new Map((weights.data || []).map((r) => [`${r.dim}|${r.key}`, Number(r.weight)]));
  const posts = offers.size;
  const people = new Set(clicks.map((c) => c.visitor).filter(Boolean)).size;

  // cliques por dia e por hora
  const days = Array.from({ length: DAYS }, (_, i) => dayKey(new Date(Date.now() - (DAYS - 1 - i) * 86400_000).toISOString()));
  const perDay = new Map(days.map((d) => [d, 0]));
  const perHour = Array(24).fill(0) as number[];
  for (const c of clicks) { const d = dayKey(c.clicked_at); if (perDay.has(d)) perDay.set(d, perDay.get(d)! + 1); perHour[hourOf(c.clicked_at)]++; }
  const bestHours = perHour.map((n, h) => ({ h, n })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => `${x.h}h`);

  // cidades e aparelhos
  const count = <T,>(xs: T[]) => [...xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map<T, number>())].sort((a, b) => b[1] - a[1]);
  const cities = count(clicks.filter((c) => c.city || c.region).map((c) => [c.city, c.region].filter(Boolean).join(" · "))).slice(0, 10);
  const devices = count(clicks.map((c) => c.device || "outro"));

  // por grupo
  const byGroup = new Map<string, { clicks: number; joins: number; leaves: number; people: Set<string> }>();
  const gRow = (id: string) => byGroup.get(id) ?? byGroup.set(id, { clicks: 0, joins: 0, leaves: 0, people: new Set() }).get(id)!;
  for (const c of clicks) if (c.group_id) { const r = gRow(c.group_id); r.clicks++; if (c.visitor) r.people.add(c.visitor); }
  for (const i of inter) { if (i.kind === "join") gRow(i.group_id).joins++; if (i.kind === "leave") gRow(i.group_id).leaves++; }
  const noGroup = clicks.filter((c) => !c.group_id).length;

  // membros mais engajados (reação vale 1, resposta 2, mensagem 1)
  const nameOf = new Map((members.data || []).map((m) => [`${m.group_id}|${m.jid}`, m]));
  const score = new Map<string, { group_id: string; jid: string; phone: string | null; r: number; a: number; m: number; last: string }>();
  for (const i of inter) {
    if (!["reaction", "reply", "message"].includes(i.kind)) continue;
    const k = `${i.group_id}|${i.jid}`;
    const s = score.get(k) ?? { group_id: i.group_id, jid: i.jid, phone: i.phone, r: 0, a: 0, m: 0, last: i.at };
    if (i.kind === "reaction") s.r++; else if (i.kind === "reply") s.a++; else s.m++;
    s.phone ||= i.phone; if (i.at > s.last) s.last = i.at;
    score.set(k, s);
  }
  const top = [...score.values()].sort((x, y) => (y.r + 2 * y.a + y.m) - (x.r + 2 * x.a + x.m)).slice(0, 15);
  const leaves = inter.filter((i) => i.kind === "leave").sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);

  const table = (dim: "category" | "marketplace" | "price", label: (k: string) => string) => {
    const rows = groupBy(offers, dim).sort((a, b) => b.clicks / b.posts - a.clicks / a.posts);
    return rows.length ? (
      <table><thead><tr><th>{dim === "category" ? "Categoria" : dim === "marketplace" ? "Loja" : "Preço"}</th><th>Posts</th><th>Cliques</th><th>Por post</th><th>Na fila</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key}><td>{label(r.key)}</td><td>{r.posts}</td><td>{r.clicks}</td><td><b>{ratio(r.clicks, r.posts)}</b></td><td><Space w={w.get(`${dim}|${r.key}`) ?? 1} /></td></tr>)}</tbody></table>
    ) : <div className="empty">Sem posts no período.</div>;
  };

  return (
    <>
      <Head eyebrow={`Últimos ${DAYS} dias`} title="Desempenho"
        desc="Quem clica, de onde, em que horário e o que mais converte. Todo dia às 4h a rotina recalcula e dá mais espaço na fila ao que o grupo mais clica, sem mandar mais posts." />

      <div className="kpis">
        <Kpi ico="clique" value={clicks.length} label="cliques de pessoas" tone="tagged" />
        <Kpi ico="pessoa" value={people} label="pessoas diferentes (contagem começou hoje)" />
        <Kpi ico="envio" value={ratio(clicks.length, posts)} label={`cliques por post (${posts} posts)`} />
        <Kpi ico="grupos" value={score.size} label="membros que reagiram ou responderam" />
      </div>

      <div className="cols" style={{ marginTop: 12 }}>
        <div className="card"><h3>Cliques por dia</h3>
          <Bars unit="cliques" data={days.map((d) => ({ label: d.slice(8), tip: d.split("-").reverse().slice(0, 2).join("/"), value: perDay.get(d)! }))} />
        </div>
        <div className="card"><h3>Cliques por hora</h3>
          <Bars unit="cliques" per="hora" data={perHour.map((n, h) => ({ label: h % 3 ? "" : String(h), tip: `${h}h`, value: n }))} />
          <p className="mut" style={{ marginTop: 12 }}>{bestHours.length ? <>Horários que mais clicam: <b>{bestHours.join(", ")}</b>. Mudar o horário de envio fica com você (Grupos e filas).</> : "Ainda sem cliques suficientes."}</p>
        </div>
      </div>

      <h2>Enquete da semana</h2>
      <div className="card">
        {!poll ? <p className="mut" style={{ margin: 0 }}>Sai toda segunda às 10h no grupo. Na terça às 10h o robô conta o resultado.
          O 1º lugar sobe ×{String(BOOST[0]).replace(".", ",")} na fila e o 2º ×{String(BOOST[1]).replace(".", ",")} até a próxima enquete.</p> : <>
          <p className="mut" style={{ marginTop: 0 }}>Enquete de {brDate(poll.poll.created_at)} · {poll.voters} {poll.voters === 1 ? "pessoa votou" : "pessoas votaram"}.
            O 1º lugar sobe ×{String(BOOST[0]).replace(".", ",")} na fila e o 2º ×{String(BOOST[1]).replace(".", ",")} até a próxima.</p>
          <Bars unit="votos" per="opção" data={poll.tally.map((t) => ({ label: t.label.split(" ")[0], tip: t.label, value: t.votes }))} />
        </>}
      </div>

      <h2>O que o grupo mais clica</h2>
      <div className="card">{table("category", (k) => k.replace(/_/g, " "))}</div>
      <div className="card" style={{ marginTop: 12 }}><h3>Por faixa de preço</h3>{table("price", (k) => k)}</div>
      <div className="card" style={{ marginTop: 12 }}><h3>Por loja</h3>{table("marketplace", (k) => STORE[k] ?? k)}</div>

      <h2>Por grupo</h2>
      <div className="card">
        <table><thead><tr><th>Grupo</th><th>Membros</th><th>Cliques</th><th>Pessoas</th><th>Entraram</th><th>Saíram</th></tr></thead>
          <tbody>
            {groups.map((g) => { const r = byGroup.get(g.id); return (
              <tr key={g.id}><td>{g.name}</td><td>{g.members ?? "–"}</td><td><b>{r?.clicks ?? 0}</b></td><td>{r?.people.size ?? 0}</td><td className="ok">{r?.joins ?? 0}</td><td className="bad">{r?.leaves ?? 0}</td></tr>); })}
            {noGroup > 0 && <tr><td className="mut">Links antigos (antes do rastreio por grupo)</td><td /><td>{noGroup}</td><td /><td /><td /></tr>}
          </tbody></table>
      </div>

      <h2>De onde vêm as pessoas (página do grupo)</h2>
      <p className="mut" style={{ marginTop: -4 }}>Divulgue a página com o nome do lugar no fim, por exemplo <code>/grupo?origem=insta</code>, <code>?origem=status</code> ou <code>?origem=indicacao</code>.
        Sem nada no fim aparece como &quot;direto&quot;. Conta pessoas diferentes; prévia de link e robôs ficam de fora.</p>
      <div className="grid">
        {origens.map(({ t, rows }) => (
          <div key={t} className="card"><h3>{t}</h3>
            {rows.length ? (
              <table><thead><tr><th>Origem</th><th>Abriram</th><th>Tocaram em Entrar</th><th>Taxa</th></tr></thead>
                <tbody>{rows.map((r) => <tr key={r.origem}><td>{r.origem}</td><td>{r.pessoas}</td><td><b>{r.entrar}</b></td><td>{r.taxa}%</td></tr>)}</tbody></table>
            ) : <div className="empty">Ninguém abriu a página do grupo nesse período.</div>}
          </div>
        ))}
      </div>

      <div className="cols" style={{ marginTop: 12 }}>
        <div className="card"><h3>De onde clicam</h3>
          {cities.length ? <table><tbody>{cities.map(([c, n]) => <tr key={c}><td>{c}</td><td style={{ textAlign: "right" }}><b>{n}</b> <span className="mut">{pct(n, clicks.length)}%</span></td></tr>)}</tbody></table>
            : <div className="empty">{process.env.IPGEO_KEY ? "As cidades aparecem conforme chegam cliques novos." : "Falta a chave IPGEO_KEY para descobrir a cidade (veja abaixo)."}</div>}
        </div>
        <div className="card"><h3>Aparelho</h3>
          {devices.length ? <table><tbody>{devices.map(([d, n]) => <tr key={d}><td>{{ android: "Android", iphone: "iPhone", pc: "Computador", outro: "Outro" }[d] ?? d}</td><td style={{ textAlign: "right" }}><b>{n}</b> <span className="mut">{pct(n, clicks.length)}%</span></td></tr>)}</tbody></table>
            : <div className="empty">Sem cliques no período.</div>}
        </div>
      </div>

      <h2>Membros mais engajados</h2>
      <div className="card">
        {top.length ? (
          <table><thead><tr><th>Pessoa</th><th>Número</th><th>Grupo</th><th>Reações</th><th>Respostas</th><th>Mensagens</th><th>Última vez</th></tr></thead>
            <tbody>{top.map((s) => { const m = nameOf.get(`${s.group_id}|${s.jid}`); return (
              <tr key={`${s.group_id}|${s.jid}`}><td>{m?.name || "–"}</td><td style={{ fontFamily: "var(--mono)" }}>{formatPhone(s.phone || m?.phone || null)}</td><td>{gName.get(s.group_id)}</td>
                <td>{s.r}</td><td>{s.a}</td><td>{s.m}</td><td className="mut">{brDate(s.last)}</td></tr>); })}</tbody></table>
        ) : <div className="empty">O robô começa a registrar reações e respostas a partir de agora. O clique no link não mostra o número (o WhatsApp não informa).</div>}
        {leaves.length > 0 && <>
          <h3 style={{ marginTop: 22 }}>Saíram recentemente</h3>
          {leaves.map((l, i) => <div key={i} className="alert"><Icon name="sair" size={16} /><span>{formatPhone(l.phone)} · {gName.get(l.group_id)} · <span className="mut">{brDate(l.at)}</span></span></div>)}
        </>}
      </div>

      <h2>O que depende de você</h2>
      <div className="cols">
        <div className="card stack">
          <h3>Aviso na descrição do grupo (LGPD)</h3>
          <p className="mut">Como o sistema guarda reações e respostas pelo número, cole este texto na descrição de cada grupo:</p>
          <pre style={{ whiteSpace: "pre-wrap", background: "var(--muted)", padding: 12, borderRadius: 4, fontFamily: "var(--mono)", fontSize: 12.5 }}>{`Para melhorar as ofertas, medimos de forma automática os cliques nos links (cidade aproximada e tipo de aparelho) e as reações e respostas no grupo, associadas ao seu número. Não vendemos nem compartilhamos esses dados. Para não participar, é só sair do grupo ou pedir a exclusão dos seus dados a um administrador.`}</pre>
        </div>
        <div className="card stack">
          <h3>Cidade de quem clica</h3>
          {process.env.IPGEO_KEY ? <p><span className="pill ok">ligado</span> As cidades são consultadas a cada 10 min e o IP é apagado em seguida.</p> : <>
            <p>Crie uma conta grátis em <b>ipgeolocation.io</b> (1.000 consultas por dia, uso comercial liberado), copie a chave e coloque no Render como <code>IPGEO_KEY</code>.</p>
            <p className="mut">Sem a chave, o resto funciona e o IP é apagado depois de 3 dias.</p>
          </>}
        </div>
      </div>
    </>
  );
}
