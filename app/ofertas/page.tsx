import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, fetchAll } from "@/lib/db";
import { brl, commission, CommissionText, Head, STORE } from "@/lib/ui";
import { getSettings } from "@/lib/settings";
import {
  classify, DEFAULT_FILTER, filterFrom, isDefault, KIND_LABEL, scoreText, simulate, type Kind, type OfferFilter, type SimRow,
} from "@/lib/offer-filter";
export const dynamic = "force-dynamic";

async function blacklistSeller(form: FormData) {
  "use server";
  await db.from("sellers").update({ blacklisted: true }).eq("id", String(form.get("seller")));
  revalidatePath("/ofertas");
}

/** Lê o filtro do formulário (ou dos parâmetros da simulação) */
function readFilter(get: (k: string) => string | null | undefined): OfferFilter {
  const n = (k: string) => { const v = Number(String(get(k) ?? "").replace(",", ".")); return Number.isFinite(v) && v > 0 ? v : null; };
  return filterFrom({ minDiscount: n("md") ?? 0, minPrice: n("pmin"), maxPrice: n("pmax"), freeShippingOnly: get("fs") === "on" }, n("ms") ?? 0);
}
async function saveFilter(form: FormData) {
  "use server";
  const f = readFilter((k) => form.get(k) as string | null);
  const { minScore, ...rest } = f;
  await db.from("settings").update({ min_score: minScore, offer_filter: rest, updated_at: new Date().toISOString() }).eq("id", 1);
  revalidatePath("/ofertas");
  redirect("/ofertas?salvo=1");
}
async function resetFilter() {
  "use server";
  const { minScore, ...rest } = DEFAULT_FILTER;
  await db.from("settings").update({ min_score: minScore, offer_filter: rest, updated_at: new Date().toISOString() }).eq("id", 1);
  revalidatePath("/ofertas");
  redirect("/ofertas?salvo=1");
}

const KIND_PILL: Record<Kind, string> = { ok: "pill ok", golpe: "pill bad", repetido: "pill mut", filtro: "pill warn", nota: "pill warn", outro: "pill mut" };
const KIND_HELP: Record<Kind, string> = {
  ok: "passou no antigolpe e foi para a fila",
  golpe: "sinal forte de golpe ou termo proibido — sempre barrado",
  repetido: "já estava na fila, já foi postado há pouco ou tem um parecido melhor",
  nota: "a nota antigolpe ficou abaixo do mínimo",
  filtro: "barrado pelo filtro que você escolheu",
  outro: "você tirou da fila, saiu por ficar velha, ou foi um teste",
};
/** "- loja nota baixa" → "Loja nota baixa" */
const nice = (r: string) => { const t = r.replace(/^[+-]\s*/, ""); return t.charAt(0).toUpperCase() + t.slice(1); };

type Row = SimRow & { id: string; created_at: string; commission_rate: number | null; title: string; image_url: string | null; seller: { id: string; name: string | null; blacklisted: boolean } | null };

export default async function Avaliadas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const cfg = await getSettings();
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const raw = await fetchAll<Record<string, any>>(() => db.from("offers")
    .select("id, created_at, status, trust_score, trust_reasons, price, list_price, commission_rate, free_shipping, products(title, image_url, marketplace, sellers(id, name, blacklisted))")
    .gte("created_at", since).order("created_at", { ascending: false }));
  const rows: Row[] = raw.filter((o) => o.products).map((o) => ({
    id: o.id, created_at: o.created_at, status: o.status, trust_score: o.trust_score, trust_reasons: o.trust_reasons,
    price: Number(o.price), list_price: o.list_price == null ? null : Number(o.list_price), commission_rate: o.commission_rate,
    free_shipping: o.free_shipping, marketplace: o.products.marketplace, title: o.products.title, image_url: o.products.image_url, seller: o.products.sellers,
  }));
  const kinds = rows.map((o) => classify(o, cfg.minScore));
  const count = (k: Kind) => kinds.filter((x) => x === k).length;
  const top = new Map<string, number>();
  rows.forEach((o, i) => { if (kinds[i] !== "ok") for (const r of o.trust_reasons || []) if (!r.startsWith("+")) { const k = nice(r).replace(/\d+%/, "X%").replace(/: .*/, ""); top.set(k, (top.get(k) ?? 0) + 1); } });
  const topReasons = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  // simulação (não muda nada): filtro novo vs. o atual, nas ofertas reais da semana
  const simOn = sp.sim === "1";
  const next = simOn ? readFilter((k) => sp[k]) : cfg.filter;
  const sim = simOn ? simulate(rows, cfg.filter, next) : null;
  const f = simOn ? next : cfg.filter;

  const tipo = (sp.tipo as Kind | undefined) ?? "todas";
  const list = rows.map((o, i) => ({ o, k: kinds[i] })).filter((x) => tipo === "todas" || x.k === tipo).slice(0, 150);

  return (
    <>
      <Head eyebrow="Ofertas" title="Avaliadas" desc="Tudo que os robôs acharam nos últimos 7 dias: o que passou, o que ficou de fora e por quê." />
      {sp.salvo && <div className="card" style={{ marginBottom: 12 }}>✅ Filtro salvo. Vale a partir da próxima coleta.</div>}

      <div className="kpis" style={{ gridTemplateColumns: "repeat(5,1fr)", marginBottom: 8 }}>
        {(["ok", "golpe", "repetido", "nota", "filtro"] as Kind[]).map((k) => (
          <a key={k} href={`/ofertas?tipo=${k}`} className={`card kpi${tipo === k ? " tagged" : ""}`} title={KIND_HELP[k]} style={{ textDecoration: "none", color: "inherit" }}>
            <div className="big">{count(k)}</div><div className="lbl">{KIND_LABEL[k].toLowerCase()}</div>
          </a>
        ))}
      </div>
      {topReasons.length > 0 && (
        <p className="mut" style={{ marginTop: 0 }}>Motivos mais comuns de ficar de fora: {topReasons.map(([r, n]) => `${r} (${n})`).join(" · ")}</p>
      )}

      <details className="card" open={simOn || !isDefault(cfg.filter)} style={{ marginBottom: 16 }}>
        <summary><b>⚙️ Filtro das ofertas</b> <span className={isDefault(cfg.filter) ? "pill ok" : "pill warn"}>{isDefault(cfg.filter) ? "padrão (antigolpe)" : "personalizado"}</span></summary>
        <div className="card" style={{ background: "var(--muted)", margin: "12px 0", padding: 12 }}>
          ⚠️ <b>O filtro padrão já é o antigolpe</b>: ele olha a loja, as vendas, as avaliações e o histórico de preço, e só deixa passar nota 70 ou mais.
          Você pode mexer do jeito que achar melhor, mas baixar a nota deixa passar lojas menos confiáveis.
          <b> Golpe e repetidos continuam sempre barrados</b>, qualquer que seja o filtro.
        </div>
        <form action="/ofertas" style={{ display: "grid", gap: 10 }}>
          <input type="hidden" name="sim" value="1" />
          <div className="bfilters">
            <label>Nota antigolpe mínima
              <select name="ms" defaultValue={String(f.minScore)}>
                {[[70, "70 — padrão (recomendado)"], [80, "80 — mais rigoroso"], [60, "60 — mais solto"], [50, "50 — bem solto"], [0, "Passa tudo (menos golpe)"]]
                  .concat([[f.minScore, `${f.minScore}`]]).filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i)
                  .map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            <label>Desconto mínimo
              <select name="md" defaultValue={String(f.minDiscount)}>
                {[0, 10, 20, 30, 40, 50].concat([f.minDiscount]).filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b)
                  .map((v) => <option key={v} value={v}>{v ? `${v}% ou mais` : "qualquer"}</option>)}
              </select>
            </label>
            <label>Preço de (R$)<input name="pmin" inputMode="decimal" defaultValue={f.minPrice ?? ""} placeholder="qualquer" /></label>
            <label>até (R$)<input name="pmax" inputMode="decimal" defaultValue={f.maxPrice ?? ""} placeholder="qualquer" /></label>
            <label style={{ flexDirection: "row", alignItems: "center", alignSelf: "end", color: "var(--text)" }}>
              <input type="checkbox" name="fs" defaultChecked={f.freeShippingOnly} /> só frete grátis
            </label>
          </div>
          <span className="mut" style={{ fontSize: 13 }}>“Só frete grátis” vale para o Mercado Livre (a Shopee e a Amazon não informam o frete, então não são barradas por isso).</span>
          <div className="row">
            <button>🧪 Simular (não muda nada)</button>
            <button className="primary" formAction={saveFilter}>Salvar filtro</button>
            {!isDefault(cfg.filter) && <button className="ghost" formAction={resetFilter}>Voltar ao padrão</button>}
          </div>
        </form>

        {sim && (
          <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
            <b>Resultado da simulação nas {sim.total} ofertas dos últimos 7 dias:</b>
            <div>Com o filtro de hoje passaram <b>{sim.before}</b>. Com esse filtro passariam <b>{sim.after}</b>
              {" "}({sim.after - sim.before >= 0 ? "+" : ""}{sim.after - sim.before}).</div>
            {sim.gained.length > 0 && <details><summary className="ok">Entrariam {sim.gained.length} que hoje ficam de fora</summary>
              <ul>{sim.gained.slice(0, 12).map((i) => <li key={i}>{rows[i].title.slice(0, 80)} — {brl(rows[i].price)} · {scoreText(rows[i].trust_score, f.minScore)}</li>)}</ul></details>}
            {sim.lost.length > 0 && <details><summary className="bad">Sairiam {sim.lost.length} que hoje passam</summary>
              <ul>{sim.lost.slice(0, 12).map((i) => <li key={i}>{rows[i].title.slice(0, 80)} — {brl(rows[i].price)}</li>)}</ul></details>}
            <span className="mut" style={{ fontSize: 13 }}>Gostou? Clique em “Salvar filtro”. Nada mudou até você salvar.</span>
          </div>
        )}
      </details>

      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {(["todas", "ok", "golpe", "repetido", "nota", "filtro", "outro"] as const).map((k) => (
          <a key={k} href={`/ofertas${k === "todas" ? "" : `?tipo=${k}`}`} className={tipo === k ? "pill ok" : "pill"}>{k === "todas" ? "Todas" : KIND_LABEL[k]}</a>
        ))}
      </div>

      <table>
        <thead><tr><th></th><th>Produto</th><th>Preço</th><th>Comissão</th><th>Por quê</th><th></th></tr></thead>
        <tbody>{list.map(({ o, k }) => {
          const neg = (o.trust_reasons || []).filter((r) => !r.startsWith("+"));
          const pos = (o.trust_reasons || []).filter((r) => r.startsWith("+"));
          return (
            <tr key={o.id}>
              <td>{o.image_url && <img className="th" src={o.image_url} alt="" />}</td>
              <td>{o.title}<div className="mut">{STORE[o.marketplace] ?? o.marketplace} · {o.seller?.name}</div></td>
              <td>{brl(o.price)}{o.list_price && <div className="mut"><s>{brl(o.list_price)}</s></div>}</td>
              <td><CommissionText c={commission(o.price, o.commission_rate, cfg.defaultCommissionPct)} /></td>
              <td style={{ minWidth: 240 }}>
                <span className={KIND_PILL[k]} title={KIND_HELP[k]}>{KIND_LABEL[k]}</span>
                <div style={{ fontSize: 13, marginTop: 4 }}><b className={o.trust_score >= cfg.minScore ? "ok" : "bad"}>{scoreText(o.trust_score, cfg.minScore)}</b></div>
                {neg.length > 0 && <ul className="bad" style={{ margin: "4px 0 0", paddingLeft: 16, fontSize: 13 }}>{neg.map((r) => <li key={r}>{nice(r)}</li>)}</ul>}
                {pos.length > 0 && <ul className="ok" style={{ margin: "2px 0 0", paddingLeft: 16, fontSize: 13 }}>{pos.map((r) => <li key={r}>{nice(r)}</li>)}</ul>}
              </td>
              <td>{o.seller && !o.seller.blacklisted && (
                <form action={blacklistSeller}><input type="hidden" name="seller" value={o.seller.id} /><button className="sm ghost" title="Nunca mais postar dessa loja">Bloquear loja</button></form>)}</td>
            </tr>
          );
        })}</tbody>
      </table>
      {!list.length && <div className="empty">Nada aqui nos últimos 7 dias.</div>}
    </>
  );
}
