import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { brl } from "@/lib/ui";
import { filtersFromForm, filtersText, LEVEL_LABEL, SELLER_FILTERS, SORTS, soldText, type SearchFilters } from "@/lib/value";
import type { SellerLevel } from "@/lib/db";
import { shopeeEnabled } from "@/worker/collectors/shopee";
import { getKey } from "@/lib/keys";
import AutoRefresh from "../whatsapp/refresh";
export const dynamic = "force-dynamic";

interface Result {
  title: string; price: number; listPrice?: number; url: string; affiliateUrl?: string; image?: string;
  seller?: string; official: boolean; score: number; blocked: boolean; approved: boolean; reasons: string[];
  level?: SellerLevel; rating?: number; sold?: number; value?: number; why?: string[];
}

const STORE: Record<string, string> = { mercadolivre: "Mercado Livre", shopee: "Shopee", amazon: "Amazon" };

async function search(form: FormData) {
  "use server";
  const query = String(form.get("q") || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const stores = form.getAll("store").map(String).filter((s) => s in STORE);
  if (query.length < 2) redirect("/busca?erro=" + encodeURIComponent("Digite pelo menos 2 letras."));
  if (!stores.length) redirect("/busca?erro=" + encodeURIComponent("Escolha pelo menos uma loja."));
  const filters = filtersFromForm((k) => form.get(k) as string | null);
  if (filters.min && filters.max && filters.min > filters.max) redirect("/busca?erro=" + encodeURIComponent("O preço mínimo está maior que o máximo."));
  await db.from("searches").insert(stores.map((marketplace) => ({ query, marketplace, filters })));
  revalidatePath("/busca");
}
async function toggleRequests(form: FormData) {
  "use server";
  await db.from("settings").update({ requests_on: form.get("on") === "1" }).eq("id", 1);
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
  const [{ data: rows }, cfg, { data: reqs }, { data: st }] = await Promise.all([
    db.from("searches").select("*").order("created_at", { ascending: false }).limit(12),
    getSettings(),
    db.from("group_requests").select("id, name, text, query, status, created_at, answered_at, error").order("created_at", { ascending: false }).limit(15),
    db.from("settings").select("requests_on").eq("id", 1).single(),
  ]);
  const reqOn = st?.requests_on ?? true;
  const REQ: Record<string, [string, string]> = {
    pending: ["buscando…", "pill"], answered: ["respondido", "pill ok"], nothing: ["não achou", "pill"],
    limit: ["passou do limite", "pill bad"], error: ["erro", "pill bad"],
  };
  const shopee = shopeeEnabled();
  const amazon = !!(await getKey("AMAZON_TAG"));
  const busy = rows?.some((r) => r.status === "pending" || r.status === "running");

  return (
    <>
      {busy && <AutoRefresh seconds={5} />}
      <h1>Buscar produtos</h1>
      <p className="mut">
        Digite o produto. O robô busca na loja, passa cada resultado pelo antigolpe (vendedor, avaliações, desconto
        suspeito, histórico de preço) e mostra os aprovados já com o seu link de afiliado. Nada é postado no grupo.
        Mercado Livre: processado pelo seu PC (precisa estar ligado), leva 1 a 3 min. Amazon: processada pelo seu PC (precisa estar ligado); o robô confere vendedor e nota dos 6 primeiros produtos, leva 1 a 3 min.
      </p>
      {erro && <p className="bad">{erro}</p>}
      <form action={search} className="card" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input name="q" required minLength={2} maxLength={120} placeholder="Ex.: air fryer 5 litros" style={{ flex: "1 1 260px" }} />
        <label><input type="checkbox" name="store" value="mercadolivre" defaultChecked /> Mercado Livre</label>
        <label title={shopee ? "" : "aguardando a Shopee liberar a API"}>
          <input type="checkbox" name="store" value="shopee" defaultChecked={shopee} disabled={!shopee} /> Shopee{!shopee && " (API pendente)"}
        </label>
        <label title={amazon ? "abre os 6 primeiros produtos para conferir o vendedor; leva 1 a 2 min" : "coloque o seu ID de Associado em Integrações"}>
          <input type="checkbox" name="store" value="amazon" defaultChecked={amazon} disabled={!amazon} /> Amazon{!amazon && " (sem ID de Associado)"}
        </label>
        <button className="primary">Buscar</button>
        <div className="bfilters">
          <label>Vendedor
            <select name="seller" defaultValue="todos">{Object.entries(SELLER_FILTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label>Avaliação do produto
            <select name="rating" defaultValue="">
              <option value="">Todas</option><option value="4">⭐ 4 ou mais</option><option value="4.5">⭐ 4,5 ou mais</option><option value="4.8">⭐ 4,8 ou mais</option>
            </select>
          </label>
          <label>Preço de (R$)<input name="min" type="number" min={0} step="1" placeholder="sem mínimo" defaultValue={cfg.filter.minPrice ?? ""} /></label>
          <label>até (R$)<input name="max" type="number" min={0} step="1" placeholder="sem máximo" defaultValue={cfg.filter.maxPrice ?? ""} /></label>
          <label>Nota antigolpe mínima
            <select name="ms" defaultValue={String(cfg.filter.minScore)}>
              {[[70, "70 (padrão)"], [80, "80 (rigoroso)"], [60, "60 (solto)"], [50, "50 (bem solto)"], [0, "Passa tudo"], [cfg.filter.minScore, String(cfg.filter.minScore)]]
                .filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label>Desconto mínimo
            <select name="md" defaultValue={String(cfg.filter.minDiscount)}>
              {[0, 10, 20, 30, 40, 50, cfg.filter.minDiscount].filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b)
                .map((v) => <option key={v} value={v}>{v ? `${v}% ou mais` : "qualquer"}</option>)}
            </select>
          </label>
          <label style={{ flexDirection: "row", alignItems: "center", alignSelf: "end", color: "var(--text)" }}>
            <input type="checkbox" name="fs" defaultChecked={cfg.filter.freeShippingOnly} /> só frete grátis (ML)
          </label>
          <label>Ordenar por
            <select name="sort" defaultValue="custo">{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
        </div>
        <p className="mut" style={{ margin: 0, flexBasis: "100%" }}>
          <b>Como ordenamos:</b> por padrão vêm todos os vendedores, e no topo fica o de <b>melhor custo-benefício</b> — nem sempre o mais
          barato, nem o mais caro. A nota (0 a 100) junta: confiança do antigolpe (30%), avaliação do produto (20%), quantidade vendida (20%),
          nível do vendedor — loja oficial, MercadoLíder, Shopee Mall/Indicado (15%) — e preço comparado aos outros resultados (15%).
          Use os filtros acima para buscar do seu jeito.
        </p>
        <p className="mut" style={{ margin: 0, flexBasis: "100%" }}>
          ⚠️ Nota, desconto, preço e frete já vêm com o <a href="/ofertas">filtro salvo nas Avaliadas</a> (o padrão é o antigolpe). Pode mudar só para esta busca.
          Golpe continua sempre barrado. Os pedidos do grupo usam o filtro salvo.
        </p>
      </form>

      <section className="card" style={{ marginTop: 16 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, flex: 1 }}>Pedidos no grupo</h2>
          <span className={reqOn ? "pill ok" : "pill"}>{reqOn ? "ligado" : "desligado"}</span>
          <form action={toggleRequests}><input type="hidden" name="on" value={reqOn ? "0" : "1"} /><button>{reqOn ? "Desligar" : "Ligar"}</button></form>
        </div>
        <p className="mut">Quando alguém escreve no grupo <b>“procuro air fryer”</b> (ou “alguém tem promo de…”, “tô procurando…”),
          o robô faz esta mesma busca e responde citando a mensagem, com até 2 opções aprovadas no antigolpe.
          Limite: 3 pedidos por pessoa e 30 por grupo por dia; respostas das 8h às 22h. O Mercado Livre depende do seu PC ligado
          (se não responder em 8 min, vai só com a Shopee).</p>
        {reqs?.length ? (
          <table>
            <thead><tr><th>Quando</th><th>Quem</th><th>Mensagem</th><th>Buscou</th><th>Situação</th></tr></thead>
            <tbody>{reqs.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                <td>{r.name || "–"}</td>
                <td>{r.text.slice(0, 80)}</td>
                <td>{r.query}</td>
                <td><span className={REQ[r.status]?.[1] ?? "pill"} title={r.error ?? ""}>{REQ[r.status]?.[0] ?? r.status}</span></td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="mut">Nenhum pedido ainda.</p>}
      </section>

      {rows?.map((s) => {
        const results = (s.results || []) as Result[];
        const ok = results.filter((r) => r.approved);
        const out = results.filter((r) => !r.approved);
        return (
          <section key={s.id} className="card" style={{ marginTop: 16 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, flex: 1 }}>“{s.query}” <span className="pill">{STORE[s.marketplace]}</span>
                <div className="mut" style={{ fontSize: 12, fontWeight: 400 }}>{filtersText(s.filters as SearchFilters | null, brl)}</div></h2>
              <span className="mut">{new Date(s.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
              {(s.status === "error" || s.status === "done") && <form action={retry}><input type="hidden" name="id" value={s.id} /><button>Buscar de novo</button></form>}
              <form action={remove}><input type="hidden" name="id" value={s.id} /><button>Apagar</button></form>
            </div>
            {s.status === "pending" && <p className="mut"> Na fila… {s.marketplace === "mercadolivre" && "(o seu PC pega em até 2 min)"}</p>}
            {s.status === "running" && <p className="mut">Buscando e checando os vendedores…</p>}
            {s.status === "error" && <p className="bad">Erro: {s.error}</p>}
            {s.status === "done" && (
              <>
                <p className="mut">{ok.length} aprovado(s) no antigolpe (nota mínima {(s.filters as SearchFilters | null)?.minScore ?? cfg.minScore}) · {out.length} descartado(s)</p>
                {ok.length > 0 && (
                  <table>
                    <thead><tr><th></th><th>Produto</th><th>Preço</th><th>Custo-benefício</th><th>Antigolpe</th><th>Link</th></tr></thead>
                    <tbody>{ok.map((r, i) => (
                      <tr key={i}>
                        <td>{r.image && <img className="th" src={r.image} alt="" />}</td>
                        <td>{i === 0 && r.value != null && (!s.filters || (s.filters as SearchFilters).sort === "custo") && <span className="pill ok" style={{ marginRight: 6 }}>⭐ melhor escolha</span>}{r.title}
                          <div className="mut">{r.seller || "vendedor"}{r.level ? ` · ${LEVEL_LABEL[r.level]}` : ""}
                            {r.rating ? ` · ⭐ ${String(r.rating).replace(".", ",")}` : ""}{r.sold ? ` · ${soldText(r.sold)} vendidos` : ""}</div></td>
                        <td><b>{brl(r.price)}</b>{r.listPrice && <div className="mut"><s>{brl(r.listPrice)}</s></div>}</td>
                        <td>{r.value != null ? <><b>{r.value}</b>{r.why?.length ? <div className="mut" style={{ fontSize: 11 }}>{r.why.join(" · ")}</div> : null}</> : "–"}</td>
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
                        <td>{brl(r.price)}</td><td><b className="bad">{r.blocked ? "barrado" : r.score}</b></td>
                        <td>{r.url && <a href={r.url} target="_blank" rel="noreferrer" title="Abre a página normal da loja (sem link de afiliado), só para você conferir">abrir</a>}</td></tr>))}</tbody></table>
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
