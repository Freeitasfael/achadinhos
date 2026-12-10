import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commission, Head, Prod, STORE } from "@/lib/ui";
import { getSettings } from "@/lib/settings";
export const dynamic = "force-dynamic";

async function remove(form: FormData) {
  "use server";
  const offerId = String(form.get("offer"));
  await db.from("queue_items").delete().eq("offer_id", offerId);
  await db.from("offers").update({ status: "rejected" }).eq("id", offerId);
  revalidatePath("/fila");
}

type Q = { id: string; offer_id: string; offers: { price: number; list_price: number | null; trust_score: number | null; commission_rate: number | null; ai_image_url: string | null; products: { title: string; image_url: string | null; marketplace: string; category: string | null } } };

export default async function Fila({ searchParams }: { searchParams: Promise<{ loja?: string }> }) {
  const { loja } = await searchParams;
  let q = db.from("queue_items").select("id, offer_id, offers!inner(price, list_price, trust_score, commission_rate, ai_image_url, products!inner(title, image_url, marketplace, category))")
    .order("created_at").limit(120);
  if (loja) q = q.eq("offers.products.marketplace", loja);
  const [{ data }, total, cfg] = await Promise.all([q, db.from("queue_items").select("id", { count: "exact", head: true }), getSettings()]);
  const items = (data || []) as unknown as Q[];
  const cats = Object.entries(items.reduce<Record<string, number>>((a, i) => {
    const c = i.offers.products.category || "outros"; a[c] = (a[c] || 0) + 1; return a;
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8);

  return (
    <>
      <Head eyebrow="Ofertas" title="Fila de posts" desc={<><b>{total.count ?? 0}</b> produtos aprovados esperando a vez. O robô mistura os tipos na hora de enviar.</>}>
          <a href="/fila"><button className={!loja ? "primary sm" : "sm"}>Todas</button></a>
          {Object.entries(STORE).map(([k, v]) => <a key={k} href={`/fila?loja=${k}`}><button className={loja === k ? "primary sm" : "sm"}>{v}</button></a>)}
      </Head>
      {cats.length > 0 && <p className="row">{cats.map(([c, n]) => <span key={c} className="pill">{c.replace(/_/g, " ")} · {n}</span>)}</p>}
      {items.length ? (
        <div className="prods">
          {items.map((i) => (
            <Prod key={i.id} p={{ id: i.id, title: i.offers.products.title, image: i.offers.ai_image_url || i.offers.products.image_url, price: i.offers.price, list: i.offers.list_price, store: i.offers.products.marketplace, score: i.offers.trust_score, commission: commission(i.offers.price, i.offers.commission_rate, cfg.defaultCommissionPct) }}>
              <form action={remove}><input type="hidden" name="offer" value={i.offer_id} /><button className="sm ghost" style={{ width: "100%" }}>Tirar da fila</button></form>
            </Prod>
          ))}
        </div>
      ) : <div className="empty">Nada na fila{loja ? ` da ${STORE[loja]}` : ""}.</div>}
    </>
  );
}
