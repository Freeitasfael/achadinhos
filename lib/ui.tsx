// Peças visuais reaproveitadas pelas telas do painel
export const brl = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const STORE: Record<string, string> = { shopee: "Shopee", mercadolivre: "Mercado Livre", amazon: "Amazon" };
export const TZ = "America/Sao_Paulo";
export const brDate = (iso: string, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, ...opts });

export function Kpi({ ico, value, label, tone }: { ico: string; value: React.ReactNode; label: string; tone?: "ok" | "bad" | "warn" }) {
  return (
    <div className="card kpi">
      <span className="ico">{ico}</span>
      <div className={`big ${tone ?? ""}`}>{value}</div>
      <div className="lbl">{label}</div>
    </div>
  );
}

/** Barras verticais de uma série só (sem legenda); valor ao passar o mouse */
export function Bars({ data, unit }: { data: { label: string; value: number; tip: string }[]; unit: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div>
      <div className="bars" role="img" aria-label={`${unit} por dia`}>
        {data.map((d) => (
          <div className="b" key={d.tip}>
            <span className="tip">{d.tip}: {d.value} {unit}</span>
            <i style={{ height: `${(d.value / max) * 100}%` }} />
            <em>{d.label}</em>
          </div>
        ))}
      </div>
      <table className="sr-only"><tbody>{data.map((d) => <tr key={d.tip}><td>{d.tip}</td><td>{d.value}</td></tr>)}</tbody></table>
    </div>
  );
}

export interface ProdCard { id: string; title: string; image?: string | null; price: number; list?: number | null; store: string; score?: number | null }
export function Prod({ p, children }: { p: ProdCard; children?: React.ReactNode }) {
  const off = p.list && p.list > p.price ? Math.round((1 - p.price / p.list) * 100) : 0;
  return (
    <div className="prod">
      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <div style={{ aspectRatio: 1, background: "var(--card2)" }} />}
      <div className="in">
        <div className="t" title={p.title}>{p.title}</div>
        <div className="p">{p.list && off ? <s>{brl(p.list)}</s> : null}{brl(p.price)}</div>
        <div className="ft">
          <span className={`pill st-${p.store}`}>{STORE[p.store] ?? p.store}</span>
          {off ? <span className="pill ok">-{off}%</span> : p.score != null ? <span className="pill acc">nota {p.score}</span> : null}
        </div>
        {children}
      </div>
    </div>
  );
}
