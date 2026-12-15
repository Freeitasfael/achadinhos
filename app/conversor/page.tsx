import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getKey } from "@/lib/keys";
import { Head, TZ } from "@/lib/ui";
import { isMlShowcase, linksIn, resolveShowcase, storeOfLink } from "@/lib/link-convert";
import { resolveUrl } from "@/lib/radar";
import { amazonAffiliateUrl, resolveAsin } from "@/worker/collectors/amazon";
import { cleanMlUrl } from "@/worker/collectors/mercadolivre";
import { cleanShopeeUrl, shopeeEnabled, shopeeShortLink } from "@/worker/collectors/shopee";
import AutoRefresh from "../whatsapp/refresh";
import Copy from "./copy";
export const dynamic = "force-dynamic";

const STORE: Record<string, string> = { mercadolivre: "Mercado Livre", shopee: "Shopee", amazon: "Amazon" };

/** Shopee e Amazon convertem na hora (aqui no servidor). Mercado Livre vai para o seu PC (gerador de links do ML). */
async function convertOne(url: string) {
  const store = storeOfLink(url);
  if (!store) {
    await db.from("link_conversions").insert({ url, store: "shopee", status: "error", error: "não é link do Mercado Livre, da Shopee nem da Amazon", processed_at: new Date().toISOString() });
    return;
  }
  const { data: row } = await db.from("link_conversions").insert({ url, store }).select("id").single();
  if (!row) return;
  const done = (f: Record<string, unknown>) => db.from("link_conversions").update({ ...f, processed_at: new Date().toISOString() }).eq("id", row.id);
  try {
    if (store === "amazon") {
      const tag = await getKey("AMAZON_TAG");
      if (!tag) throw new Error("coloque o seu ID de Associado da Amazon em Integrações");
      const asin = await resolveAsin(url);
      await done({ status: "done", target: `https://www.amazon.com.br/dp/${asin}`, result: amazonAffiliateUrl(asin, tag) });
    } else if (store === "shopee") {
      if (!shopeeEnabled()) throw new Error("a Shopee ainda não está ligada (Integrações)");
      const real = /\/\/(s\.shopee\.com\.br|shp\.ee)\//i.test(url) ? await resolveUrl(url) : url;
      if (storeOfLink(real) !== "shopee") throw new Error("o link não abre uma página da Shopee");
      const page = cleanShopeeUrl(real); // tira o código de afiliado de quem mandou
      await done({ status: "done", target: page, result: await shopeeShortLink(page, ["conversor"]) });
    } else {
      let real = /\/\/(meli\.la|mlb\.am)\//i.test(url) ? await resolveUrl(url) : url;
      // link de outro afiliado abre a vitrine dele: acha o produto em destaque (o do link)
      if (isMlShowcase(real)) real = (await resolveShowcase(url)) ?? "";
      if (!real) throw new Error("esse link abre a vitrine de outro afiliado e não achei o produto nela: cole o link da página do produto");
      if (storeOfLink(real) !== "mercadolivre") throw new Error("o link não abre uma página do Mercado Livre");
      // o gerador de links do ML só abre logado: o seu PC converte em até 2 min
      await db.from("link_conversions").update({ target: cleanMlUrl(real) }).eq("id", row.id);
    }
  } catch (e) {
    await done({ status: "error", error: (e as Error).message.slice(0, 200) });
  }
}

async function convert(form: FormData) {
  "use server";
  for (const u of linksIn(String(form.get("links") || ""))) await convertOne(u);
  revalidatePath("/conversor");
}
async function retry(form: FormData) {
  "use server";
  const id = String(form.get("id"));
  const { data } = await db.from("link_conversions").select("url").eq("id", id).single();
  if (data) { await db.from("link_conversions").delete().eq("id", id); await convertOne(data.url); }
  revalidatePath("/conversor");
}
async function clear() {
  "use server";
  await db.from("link_conversions").delete().neq("status", "pending");
  revalidatePath("/conversor");
}

export default async function Conversor() {
  const { data: rows } = await db.from("link_conversions").select("*").order("created_at", { ascending: false }).limit(30);
  const pending = (rows || []).some((r) => r.status === "pending");
  return (
    <>
      <Head eyebrow="Ofertas" title="Conversor de link" desc="Cole o link de um produto do Mercado Livre, da Shopee ou da Amazon (até de outro afiliado) e receba o mesmo produto com o seu link de afiliado." />
      {pending && <AutoRefresh seconds={10} />}

      <form action={convert} className="card" style={{ marginBottom: 16, display: "grid", gap: 10 }}>
        <label>Links (um por linha, até 10 de uma vez)
          <textarea name="links" rows={4} required placeholder={"https://meli.la/...\nhttps://s.shopee.com.br/...\nhttps://amzn.to/..."} />
        </label>
        <div className="row"><button className="primary">Converter</button>
          <span className="mut">Shopee e Amazon: na hora. Mercado Livre: o seu PC gera em até 2 min (precisa estar ligado).</span></div>
      </form>

      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>Convertidos</h2>
        {!!rows?.length && <form action={clear}><button className="sm ghost">Limpar lista</button></form>}
      </div>
      {!rows?.length && <div className="empty">Nenhum link convertido ainda.</div>}
      <div style={{ display: "grid", gap: 10 }}>
        {(rows || []).map((r) => (
          <div key={r.id} className="card" style={{ display: "grid", gap: 6, padding: 14 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span><b>{STORE[r.store] ?? r.store}</b> <span className="mut">· {new Date(r.created_at).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></span>
              <span className={r.status === "done" ? "pill ok" : r.status === "error" ? "pill bad" : "pill"}>
                {r.status === "done" ? "pronto" : r.status === "error" ? "não deu" : "convertendo no seu PC…"}
              </span>
            </div>
            <span className="mut" style={{ wordBreak: "break-all" }}>Colado: {r.url}</span>
            {r.status === "done" && r.result && (
              <div className="row">
                <input readOnly value={r.result} style={{ flex: "1 1 280px", fontFamily: "var(--font-mono)" }} />
                <Copy text={r.result} />
                <a className="sm" href={r.result} target="_blank" rel="noopener noreferrer">abrir</a>
              </div>
            )}
            {r.status === "error" && (
              <div className="row"><span className="bad">{r.error}</span>
                <form action={retry}><input type="hidden" name="id" value={r.id} /><button className="sm ghost">Tentar de novo</button></form></div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
