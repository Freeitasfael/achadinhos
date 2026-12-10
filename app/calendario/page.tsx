import { db } from "@/lib/db";
import { bigDates } from "@/lib/dates";
import { THEMES } from "@/lib/season";
import { Head, TZ } from "@/lib/ui";
export const dynamic = "force-dynamic";

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DOW = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const pad = (n: number) => String(n).padStart(2, "0");

/** tema ativo num dia "MM-DD" (faixas que viram o ano, ex. 12-15 → 03-10) */
function themesOn(mmdd: string) {
  return THEMES.filter((t) => (t.from <= t.to ? mmdd >= t.from && mmdd <= t.to : mmdd >= t.from || mmdd <= t.to));
}

export default async function Calendario({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: TZ });
  const [y, mo] = (m && /^\d{4}-\d{2}$/.test(m) ? m : today.slice(0, 7)).split("-").map(Number);
  const first = new Date(Date.UTC(y, mo - 1, 1));
  const start = new Date(first.getTime() - first.getUTCDay() * 864e5);
  const cells = Array.from({ length: 42 }, (_, i) => new Date(start.getTime() + i * 864e5));
  const prev = mo === 1 ? `${y - 1}-12` : `${y}-${pad(mo - 1)}`;
  const next = mo === 12 ? `${y + 1}-01` : `${y}-${pad(mo + 1)}`;

  const { data: camps } = await db.from("campaigns").select("id, title, send_at, status")
    .gte("send_at", new Date(cells[0].getTime() - 864e5).toISOString()).lte("send_at", new Date(cells[41].getTime() + 2 * 864e5).toISOString())
    .neq("status", "canceled").order("send_at");
  const byDay: Record<string, typeof camps> = {};
  for (const c of camps || []) {
    const k = new Date(c.send_at).toLocaleDateString("sv-SE", { timeZone: TZ });
    (byDay[k] ||= []).push(c);
  }
  const datesByYear: Record<number, ReturnType<typeof bigDates>> = { [y - 1]: bigDates(y - 1), [y]: bigDates(y), [y + 1]: bigDates(y + 1) };

  return (
    <>
      <Head eyebrow="Planejamento" title={`${MONTHS[mo - 1]} ${y}`} desc="Datas fortes de venda, épocas que o robô usa nas buscas e as campanhas do grupo.">
          <a href={`/calendario?m=${prev}`}><button className="sm">← {MONTHS[(mo + 10) % 12]}</button></a>
          <a href={`/calendario?m=${next}`}><button className="sm">{MONTHS[mo % 12]} →</button></a>
          <a href="/campanhas"><button className="primary sm">+ Nova campanha</button></a>
      </Head>
      <div className="legend" style={{ marginBottom: 12 }}>
        <span><b style={{ background: "var(--accbg)", boxShadow: "inset 0 0 0 1px var(--accline)" }} />Data forte de venda</span>
        <span><b style={{ background: "var(--warnbg)", boxShadow: "inset 0 0 0 1px #ecd9a8" }} />Campanha esperando aprovação</span>
        <span><b style={{ background: "#eef0f9", boxShadow: "inset 0 0 0 1px #d5daf0" }} />Campanha aprovada</span>
        <span><b style={{ background: "var(--okbg)", boxShadow: "inset 0 0 0 1px #cfe6d7" }} />Campanha enviada</span>
        <span>Texto miúdo = época usada nas buscas</span>
      </div>
      <div className="cal">
        {DOW.map((d) => <div key={d} className="dow">{d}</div>)}
        {cells.map((d) => {
          const ymd = d.toISOString().slice(0, 10), mmdd = ymd.slice(5);
          const out = d.getUTCMonth() !== mo - 1;
          const big = datesByYear[d.getUTCFullYear()].filter((x) => x.md === mmdd);
          const th = themesOn(mmdd);
          return (
            <div key={ymd} data-dow={DOW[d.getUTCDay()]} className={`d${out ? " out" : ""}${ymd === today ? " today" : ""}${big.length || byDay[ymd]?.length ? " has" : ""}`}>
              <span className="n">{d.getUTCDate()}</span>
              {big.map((b) => <span key={b.name} className="ev big">{b.name}</span>)}
              {(byDay[ymd] || []).map((c) => (
                <a key={c.id} href="/campanhas" className={`ev camp ${c.status}`}>
                  {new Date(c.send_at).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })} {c.title}
                </a>
              ))}
              {th.length > 0 && <span className="theme" style={{ marginTop: "auto" }}>{th.map((t) => t.name).join(" · ")}</span>}
            </div>
          );
        })}
      </div>
    </>
  );
}
