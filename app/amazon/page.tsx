import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { brl } from "@/lib/ui";
export const dynamic = "force-dynamic";

const LINK_RE = /https?:\/\/(?:[\w-]+\.)*(?:amazon\.com\.br|amzn\.to|a\.co|link\.amazon|amzlinks\.in)\/[^\s<>"']+/gi;

async function addLinks(form: FormData) {
  "use server";
  const urls = [...new Set(String(form.get("links") || "").match(LINK_RE) || [])].slice(0, 30);
  const niche = String(form.get("niche") || "") || null;
  if (urls.length) await db.from("manual_links").insert(urls.map((url) => ({ url, niche })));
  revalidatePath("/amazon");
}
async function retry(form: FormData) {
  "use server";
  await db.from("manual_links").update({ status: "pending", error: null }).eq("id", String(form.get("id")));
  revalidatePath("/amazon");
}

const STATUS: Record<string, string> = {
  approved: "aprovada", queued: "na fila", sent: "enviada", rejected: "reprovada", blocked: "bloqueada", pending: "pendente",
};

export default async function Amazon() {
  const [{ data: links }, cfg] = await Promise.all([
    db.from("manual_links").select("*, offers(status, trust_score, trust_reasons, price, products(title, image_url))")
      .eq("marketplace", "amazon").order("created_at", { ascending: false }).limit(50),
    getSettings(),
  ]);
  const tag = process.env.AMAZON_TAG;
  return (
    <>
      <h1>Amazon</h1>
      <p className="mut">
        Cole links de produtos da Amazon (amazon.com.br, amzn.to ou link.amazon), um por linha. O robô lê cada produto,
        troca o link pelo seu {tag ? <>(tag <b>{tag}</b>)</> : <b className="bad">(AMAZON_TAG não configurada no .env)</b>} e passa pelo
        mesmo antigolpe e fila das outras lojas. Processa 1 link a cada 2 minutos.
      </p>
      <form action={addLinks} className="card" style={{ display: "grid", gap: 10 }}>
        <textarea name="links" rows={5} required placeholder={"https://www.amazon.com.br/dp/B0...\nhttps://amzn.to/..."} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select name="niche" defaultValue="">
            <option value="">Nicho: automático (pelo título)</option>
            {Object.keys(cfg.nicheKeywords).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button className="primary">Adicionar</button>
        </div>
      </form>

      <h2>Últimos links</h2>
      <table>
        <thead><tr><th></th><th>Produto</th><th>Score</th><th>Status</th><th></th></tr></thead>
        <tbody>{links?.map((l) => {
          const o = l.offers; const p = o?.products;
          return (
            <tr key={l.id}>
              <td>{p?.image_url && <img className="th" src={p.image_url} alt="" />}</td>
              <td>{p?.title || <span className="mut">{l.url}</span>}
                {o && <div className="mut">{brl(o.price)} · {(o.trust_reasons as string[]).join(" · ")}</div>}
                {l.error && <div className="bad">{l.error}</div>}</td>
              <td>{o ? <b className={o.trust_score >= cfg.minScore ? "ok" : "bad"}>{o.trust_score}</b> : "-"}</td>
              <td><span className="pill">{l.status === "pending" ? "processando" : l.status === "error" ? "erro" : STATUS[o?.status] || l.status}</span></td>
              <td>{l.status === "error" && <form action={retry}><input type="hidden" name="id" value={l.id} /><button>Tentar de novo</button></form>}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </>
  );
}
