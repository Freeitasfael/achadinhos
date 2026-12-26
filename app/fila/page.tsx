import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commission, Head, STORE } from "@/lib/ui";
import { getSettings } from "@/lib/settings";
import { rankedQueue } from "@/lib/ranking";
import { postPhoto } from "@/lib/aiimage";
import FilaGrid, { type FilaItem } from "./grid";
import ThemeCard from "./theme";
export const dynamic = "force-dynamic";

const SHOW = 120;

async function remove(offerId: string) {
  "use server";
  await db.from("queue_items").delete().eq("offer_id", offerId);
  await db.from("offers").update({ status: "rejected" }).eq("id", offerId);
  revalidatePath("/fila");
}

/** Furar fila: vai para a 1ª posição (antes de qualquer outro fixado) */
async function toFront(itemId: string) {
  "use server";
  const { data } = await db.from("queue_items").select("pin").not("pin", "is", null).order("pin").limit(1);
  const first = data?.[0]?.pin;
  await db.from("queue_items").update({ pin: first == null ? 0 : first - 1 }).eq("id", itemId);
  revalidatePath("/fila");
}

/** Arrastou: `ids` é a nova ordem do topo até onde o produto foi solto; esses ficam fixos nessa ordem */
async function reorder(ids: string[]) {
  "use server";
  if (!Array.isArray(ids) || ids.length > SHOW) return;
  await db.from("queue_items").update({ pin: null }).not("pin", "is", null).not("id", "in", `(${ids.join(",")})`);
  for (let i = 0; i < ids.length; i++) await db.from("queue_items").update({ pin: i }).eq("id", ids[i]);
  revalidatePath("/fila");
}

/** Solta o produto fixado: volta para a ordem automática (pela nota) */
async function unpin(itemId: string) {
  "use server";
  await db.from("queue_items").update({ pin: null }).eq("id", itemId);
  revalidatePath("/fila");
}

type Q = { id: string; offer_id: string; offers: { price: number; list_price: number | null; trust_score: number | null; commission_rate: number | null; ai_image_url: string | null; products: { title: string; image_url: string | null; marketplace: string; category: string | null } } };

export default async function Fila({ searchParams }: { searchParams: Promise<{ loja?: string; erro?: string }> }) {
  const { loja, erro } = await searchParams;
  const [ranked, cfg] = await Promise.all([rankedQueue(), getSettings()]);
  const pos = new Map(ranked.map((r, i) => [r.id, i]));
  const pin = new Map(ranked.map((r) => [r.id, r.pin]));
  // detalhes só dos que aparecem: na visão "Todas" os primeiros da fila; filtrando por loja, procura em toda a fila
  const want = (loja ? ranked : ranked.slice(0, SHOW)).map((r) => r.id);
  const rows: Q[] = [];
  for (let i = 0; i < want.length; i += 150) {
    let q = db.from("queue_items").select("id, offer_id, offers!inner(price, list_price, trust_score, commission_rate, ai_image_url, products!inner(title, image_url, marketplace, category))")
      .in("id", want.slice(i, i + 150));
    if (loja) q = q.eq("offers.products.marketplace", loja);
    rows.push(...(((await q).data || []) as unknown as Q[]));
  }
  rows.sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
  const items: FilaItem[] = rows.slice(0, SHOW).map((i) => ({
    id: i.id, offerId: i.offer_id, pos: (pos.get(i.id) ?? 0) + 1, pinned: pin.get(i.id) != null,
    card: {
      id: i.id, title: i.offers.products.title, image: postPhoto(i.offers.ai_image_url, i.offers.products.image_url), price: i.offers.price,
      list: i.offers.list_price, store: i.offers.products.marketplace, score: i.offers.trust_score,
      commission: commission(i.offers.price, i.offers.commission_rate, cfg.defaultCommissionPct),
    },
  }));
  const cats = Object.entries(rows.reduce<Record<string, number>>((a, i) => {
    const c = i.offers.products.category || "outros"; a[c] = (a[c] || 0) + 1; return a;
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8);

  return (
    <>
      <Head eyebrow="Ofertas" title="Fila de posts" desc={<><b>{ranked.length}</b> produtos aprovados, na ordem em que vão sair: primeiro os que você
        fixou (📌), depois os que rendem mais (comissão, desconto e o que o grupo clica). <b>Furar fila</b> manda o produto para o 1º lugar;
        {!loja && <> ou <b>segure e arraste</b> pelo ⠿ para a posição que quiser.</>}</>}>
          <a href="/fila"><button className={!loja ? "primary sm" : "sm"}>Todas</button></a>
          {Object.entries(STORE).map(([k, v]) => <a key={k} href={`/fila?loja=${k}`}><button className={loja === k ? "primary sm" : "sm"}>{v}</button></a>)}
      </Head>
      {erro === "tema" && <div className="card bad" style={{ marginBottom: 14 }}>Tema inválido: escolha uma categoria da lista.</div>}
      {!loja && <ThemeCard themeCount={ranked.filter((r) => r.theme).length} />}
      {cats.length > 0 && <p className="row">{cats.map(([c, n]) => <span key={c} className="pill">{c.replace(/_/g, " ")} · {n}</span>)}</p>}
      {items.length
        ? <FilaGrid items={items} draggable={!loja} actions={{ remove, toFront, reorder, unpin }} />
        : <div className="empty">Nada na fila{loja ? ` da ${STORE[loja]}` : ""}.</div>}
    </>
  );
}
