import { Icon, type IconName } from "./icons";

// Peças visuais reaproveitadas pelas telas do painel
export const brl = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const STORE: Record<string, string> = { shopee: "Shopee", mercadolivre: "Mercado Livre", amazon: "Amazon" };
export const TZ = "America/Sao_Paulo";
export const brDate = (iso: string, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, ...opts });

/** Cabeçalho de tela: rótulo pequeno + título condensado + descrição + ações à direita */
export function Head({ eyebrow, title, desc, children }: { eyebrow?: React.ReactNode; title: string; desc?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Kpi({ ico, value, label, tone }: { ico: IconName; value: React.ReactNode; label: string; tone?: "hot" | "tagged" }) {
  return (
    <div className={`card kpi ${tone ?? ""}`}>
      <span className="ico"><Icon name={ico} /></span>
      <div className="big">{value}</div>
      <div className="lbl">{label}</div>
    </div>
  );
}

/** Barras verticais de uma série só (sem legenda); valor ao passar o mouse; o último dia em destaque */
export function Bars({ data, unit, per = "dia" }: { data: { label: string; value: number; tip: string }[]; unit: string; per?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div>
      <div className="bars" role="img" aria-label={`${unit} por ${per}`}>
        {data.map((d, i) => (
          <div className={`b${i === data.length - 1 ? " last" : ""}`} key={d.tip}>
            <span className="tip">{d.tip}: {d.value} {unit}</span>
            <i style={{ height: `${(d.value / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis">{data.map((d) => <em key={d.tip}>{d.label}</em>)}</div>
      <table className="sr-only"><tbody>{data.map((d) => <tr key={d.tip}><td>{d.tip}</td><td>{d.value}</td></tr>)}</tbody></table>
    </div>
  );
}

export interface ProdCard { id: string; title: string; image?: string | null; price: number; list?: number | null; store: string; score?: number | null; commission?: Commission }

/** Comissão do produto (só no painel, nunca no post): % real da loja ou a padrão das Configurações */
export interface Commission { pct: number; value: number; estimated: boolean }
export function commission(price: number, rate: number | string | null | undefined, defaultPct: number): Commission {
  const r = Number(rate);
  const pct = r > 0 ? +(r * 100).toFixed(1) : defaultPct;
  return { pct, value: (Number(price) * pct) / 100, estimated: !(r > 0) };
}
export function CommissionText({ c }: { c: Commission }) {
  const pct = String(c.pct).replace(".", ",");
  return <span className="com" title={c.estimated ? "A loja não informou: usa a % padrão das Configurações" : "% informada pela loja"}>
    Comissão {c.estimated ? "~" : ""}{pct}% · <b>{brl(c.value)}</b>{c.estimated ? " (estimada)" : ""}
  </span>;
}
export function Prod({ p, children }: { p: ProdCard; children?: React.ReactNode }) {
  const off = p.list && p.list > p.price ? Math.round((1 - p.price / p.list) * 100) : 0;
  return (
    <div className="prod">
      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <div style={{ aspectRatio: 1, background: "var(--muted)" }} />}
      {off > 0 && <span className="off">-{off}%</span>}
      <div className="in">
        <div className="t" title={p.title}>{p.title}</div>
        <div className="p">{p.list && off ? <s>{brl(p.list)}</s> : null}{brl(p.price)}</div>
        {p.commission && <CommissionText c={p.commission} />}
        <div className="ft">
          <span className={`pill st-${p.store}`}>{STORE[p.store] ?? p.store}</span>
          {p.score != null && <span className="pill">nota {p.score}</span>}
        </div>
        {children}
      </div>
    </div>
  );
}
