import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commission, CommissionText } from "@/lib/ui";
import { getSettings } from "@/lib/settings";
export const dynamic = "force-dynamic";

async function blacklistSeller(form: FormData) {
  "use server";
  await db.from("sellers").update({ blacklisted: true }).eq("id", String(form.get("seller")));
  revalidatePath("/ofertas");
}

const STATUS: Record<string, string> = {
  approved: "aprovada", queued: "na fila", sent: "enviada", rejected: "reprovada", blocked: "golpe/bloqueada", pending: "pendente",
};

export default async function Ofertas() {
  const [{ data }, cfg] = await Promise.all([db.from("offers")
    .select("*, products(title, image_url, marketplace, affiliate_url, sellers(id, name, blacklisted))")
    .order("created_at", { ascending: false }).limit(100), getSettings()]);
  return (
    <>
      <h1>Ofertas</h1>
      <p className="mut">Tudo que os robôs encontraram nas últimas coletas, com o score antigolpe.</p>
      <table>
        <thead><tr><th></th><th>Produto</th><th>Preço</th><th>Comissão</th><th>Score</th><th>Status</th><th></th></tr></thead>
        <tbody>{data?.map((o) => {
          const p = o.products;
          return (
            <tr key={o.id}>
              <td>{p?.image_url && <img className="th" src={p.image_url} alt="" />}</td>
              <td>{p?.title}<div className="mut">{p?.marketplace} · {p?.sellers?.name}</div>
                <div className="mut">{(o.trust_reasons as string[]).join(" · ")}</div></td>
              <td>R$ {Number(o.price).toFixed(2)}{o.list_price && <div className="mut"><s>R$ {Number(o.list_price).toFixed(2)}</s></div>}</td>
              <td><CommissionText c={commission(o.price, o.commission_rate, cfg.defaultCommissionPct)} /></td>
              <td className={o.trust_score >= 70 ? "ok" : "bad"}><b>{o.trust_score}</b></td>
              <td><span className="pill">{STATUS[o.status]}</span></td>
              <td>{p?.sellers && !p.sellers.blacklisted && (
                <form action={blacklistSeller}><input type="hidden" name="seller" value={p.sellers.id} /><button title="Nunca mais postar dessa loja">Bloquear loja</button></form>)}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </>
  );
}
