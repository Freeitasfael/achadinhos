import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { shopeeEnabled } from "@/worker/collectors/shopee";
import AutoRefresh from "../whatsapp/refresh";
export const dynamic = "force-dynamic";

interface Result {
  title: string; price: number; listPrice?: number; url: string; affiliateUrl?: string; image?: string;
  seller?: string; official: boolean; score: number; blocked: boolean; approved: boolean; reasons: string[];
}

const STORE: Record<string, string> = { mercadolivre: "Mercado Livre", shopee: "Shopee" };
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function search(form: FormData) {
  "use server";
  const query = String(form.get("q") || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const stores = form.getAll("store").map(String).filter((s) => s in STORE);
  if (query.length < 2) redirect("/busca?erro=" + encodeURIComponent("Digite pelo menos 2 letras."));
  if (!stores.length) redirect("/busca?erro=" + encodeURIComponent("Escolha pelo menos uma loja."));
  await db.from("searches").insert(stores.map((marketplace) => ({ query, marketplace })));
  revalidatePath("/busca");
}
async function retry(form: FormData) {
  "use server";
  await db.from("searches").update({ status: "pending", error: null, results: null }).eq("id", String(form.get("id")));
  revalidatePath("/busca");
}
async function remove(form: FormData) {
  "use server";
  await db.from("searches").delete().eq("id", String(form.get("id")));
  revalidatePath("/busca");
}

export default async function Busca({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  const [{ data: rows }, cfg] = await Promise.all([
    db.from("searches").select("*").order("created_at", { ascending: false }).limit(12),
    getSettings(),
  ]);
  const shopee = shopeeEnabled();
  const busy = rows?.some((r) => r.status === "pending" || r.status === "running");

  return (
    <>
      {busy && <AutoRefresh seconds={5} />}
      <h1>Buscar produtos</h1>
      <p className="mut">
        Digite o produto. O robô busca na loja, passa cada resultado pelo antigolpe (vendedor, avaliações, desconto
        suspeito, histórico de preço) e mostra os aprovados <b>do mais barato ao mais caro</b>, já com o seu link de
        afiliado. Nada é postado no grupo. Mercado Livre: processado pelo seu PC (precisa estar ligado), leva 1 a 3 min.
      </p>
      {erro && <p className="bad">{erro}</p>}
      <form action={search} className="card" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input name="q" required minLength={2} maxLength={120} placeholder="Ex.: air fryer 5 litros" style={{ flex: "1 1 260px" }} />
        <label><input type="checkbox" name="store" value="mercadolivre" defaultChecked /> Mercado Livre</label>
        <label title={shopee ? "" : "aguardando a Shopee liberar a API"}>
          <input type="checkbox" name="store" value="shopee" defaultChecked={shopee} disabled={!shopee} /> Shopee{!shopee && " (API pendente)"}
        </label>
        <button className="primary">🔎 Buscar</button>
      </form>

      {rows?.map((s) => {
        const results = (s.results || []) as Result[];
        const ok = results.filter((r) => r.approved);
        const out = results.filter((r) => !r.approved);
        return (
          <section key={s.id} className="card" style={{ marginTop: 16 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, flex: 1 }}>“{s.query}” <span className="pill">{STORE[s.marketplace]}</span></h2>
              <span className="mut">{new Date(s.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
              {(s.status === "error" || s.status === "done") && <form action={retry}><input type="hidden" name="id" value={s.id} /><button>Buscar de novo</button></form>}
              <form action={remove}><input type="hidden" name="id" value={s.id} /><button>Apagar</button></form>
            </div>
            {s.status === "pending" && <p className="mut">⏳ Na fila… {s.marketplace === "mercadolivre" && "(o seu PC pega em até 2 min)"}</p>}
            {s.status === "running" && <p className="mut">🔎 Buscando e checando os vendedores…</p>}
            {s.status === "error" && <p className="bad">Erro: {s.error}</p>}
            {s.status === "done" && (
              <>
                <p className="mut">{ok.length} aprovado(s) no antigolpe (score mínimo {cfg.minScore}) · {out.length} descartado(s)</p>
                {ok.length > 0 && (
                  <table>
                    <thead><tr><th></th><th>Produto</th><th>Preço</th><th>Score</th><th>Link</th></tr></thead>
                    <tbody>{ok.map((r, i) => (
                      <tr key={i}>
                        <td>{r.image && <img className="th" src={r.image} alt="" />}</td>
                        <td>{r.title}
                          <div className="mut">{r.official ? "✅ loja oficial" : r.seller || "vendedor"} · {r.reasons.filter((x) => x.startsWith("+") && x !== "+ loja oficial").join(" · ")}</div></td>
                        <td><b>{brl(r.price)}</b>{r.listPrice && <div className="mut"><s>{brl(r.listPrice)}</s></div>}</td>
                        <td><b className="ok">{r.score}</b></td>
                        <td><a href={r.affiliateUrl} target="_blank" rel="noreferrer">abrir</a>
                          <div className="mut" style={{ userSelect: "all", fontSize: 11 }}>{r.affiliateUrl}</div></td>
                      </tr>))}</tbody>
                  </table>
                )}
                {out.length > 0 && (
                  <details style={{ marginTop: 10 }}>
                    <summary className="mut">Ver descartados ({out.length}) e o motivo</summary>
                    <table><tbody>{out.map((r, i) => (
                      <tr key={i}><td>{r.title}<div className="mut">{r.reasons.join(" · ")}</div></td>
                        <td>{brl(r.price)}</td><td><b className="bad">{r.blocked ? "🚫" : r.score}</b></td></tr>))}</tbody></table>
                  </details>
                )}
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
