import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { domainOk } from "@/lib/trust";
import { couponPost, type Coupon } from "@/lib/coupon";
import { brDate, brl, Head, STORE, TZ } from "@/lib/ui";
export const dynamic = "force-dynamic";

const num = (v: FormDataEntryValue | null) => { const n = Number(String(v || "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };

async function add(form: FormData) {
  "use server";
  const link = String(form.get("link") || "").trim();
  const until = String(form.get("valid_until") || "");
  const row = {
    store: String(form.get("store")),
    code: String(form.get("code") || "").trim().toUpperCase().slice(0, 40),
    description: String(form.get("description") || "").trim().slice(0, 140) || null,
    discount: String(form.get("discount") || "").trim().slice(0, 20) || null,
    min_value: num(form.get("min_value")),
    max_discount: num(form.get("max_discount")),
    link: link && domainOk(link) ? link : null, // só link oficial da loja
    valid_until: until ? new Date(`${until}T23:59:00-03:00`).toISOString() : null,
  };
  if (!row.code) return;
  await db.from("coupons").insert(row);
  revalidatePath("/cupons");
}
async function mark(form: FormData) {
  "use server";
  const status = String(form.get("status"));
  await db.from("coupons").update({ status, tested_at: new Date().toISOString() }).eq("id", String(form.get("id")));
  revalidatePath("/cupons");
}
async function del(form: FormData) {
  "use server";
  await db.from("coupons").delete().eq("id", String(form.get("id")));
  revalidatePath("/cupons");
}

async function toCampaign(form: FormData) {
  "use server";
  const { data: c } = await db.from("coupons").select("*").eq("id", String(form.get("id"))).single();
  if (!c) return;
  await db.from("campaigns").insert({
    title: `Cupom ${STORE[c.store]} ${c.code}`.slice(0, 80),
    body: couponPost(c as Coupon),
    send_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  });
  redirect("/campanhas");
}

function Card({ c }: { c: Coupon }) {
  const expired = c.valid_until && new Date(c.valid_until) < new Date();
  const st = expired ? ["Vencido", "pill"] : { valid: ["Funciona", "pill ok"], untested: ["Testar", "pill warn"], invalid: ["Não funciona", "pill bad"], expired: ["Vencido", "pill"] }[c.status];
  return (
    <div className="cupom">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b className={`st-${c.store}`}>{STORE[c.store]}</b><span className={st[1]}>{st[0]}</span>
      </div>
      <span className="code">{c.code}</span>
      <div>
        {c.discount && <b>{c.discount} OFF </b>}
        {c.min_value ? <span className="mut">mín. {brl(c.min_value)} </span> : null}
        {c.max_discount ? <span className="mut">· limite {brl(c.max_discount)}</span> : null}
      </div>
      {c.description && <div className="mut">{c.description}</div>}
      <div className="mut">
        {c.valid_until ? `Válido até ${brDate(c.valid_until, { day: "2-digit", month: "2-digit" })}` : "Sem validade informada"}
        {c.tested_at ? ` · testado ${brDate(c.tested_at)}` : ""}
      </div>
      <div className="row" style={{ marginTop: "auto" }}>
        <form action={mark}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="valid" /><button className="sm">Funciona</button></form>
        <form action={mark}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="invalid" /><button className="sm">Não funciona</button></form>
        {c.status === "valid" && !expired && (
          <form action={toCampaign}><input type="hidden" name="id" value={c.id} /><button className="sm primary">Postar no grupo</button></form>
        )}
        <form action={del}><input type="hidden" name="id" value={c.id} /><button className="sm ghost">Excluir</button></form>
      </div>
    </div>
  );
}

export default async function Cupons() {
  const { data } = await db.from("coupons").select("*").order("created_at", { ascending: false }).limit(200);
  const all = (data || []) as Coupon[];
  const now = new Date();
  const live = (c: Coupon) => !(c.valid_until && new Date(c.valid_until) < now);
  const groups: [string, Coupon[]][] = [
    ["Funcionando", all.filter((c) => c.status === "valid" && live(c))],
    ["Para testar", all.filter((c) => c.status === "untested" && live(c))],
    ["Não funcionam ou vencidos", all.filter((c) => c.status === "invalid" || c.status === "expired" || !live(c))],
  ];
  const today = now.toLocaleDateString("sv-SE", { timeZone: TZ });

  return (
    <>
      <Head eyebrow="Grupo" title="Cupons" desc="Cadastre os cupons das lojas, marque se funcionam e mande para o grupo. Vira rascunho em Campanhas para você aprovar." />
      <div className="kpis" style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 8 }}>
        {groups.map(([name, list], i) => <div key={name} className={`card kpi${i === 0 ? " tagged" : ""}`}><div className="big">{list.length}</div><div className="lbl">{name.toLowerCase()}</div></div>)}
      </div>

      <h2>Novo cupom</h2>
      <form action={add} className="card">
        <div className="grid">
          <label>Loja<select name="store">{Object.entries(STORE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Código<input name="code" required placeholder="ATENTU12" /></label>
          <label>Desconto<input name="discount" placeholder="12% ou R$ 20" /></label>
          <label>Compra mínima (R$)<input name="min_value" inputMode="decimal" placeholder="79" /></label>
          <label>Limite do desconto (R$)<input name="max_discount" inputMode="decimal" placeholder="25" /></label>
          <label>Válido até<input name="valid_until" type="date" min={today} /></label>
        </div>
        <label>Onde vale (descrição curta)<input name="description" placeholder="Itens de bebê e pet" /></label>
        <label>Link oficial do cupom (só shopee, mercadolivre ou amazon)<input name="link" placeholder="https://..." /></label>
        <button className="primary">Adicionar cupom</button>
      </form>

      {groups.map(([name, list]) => (
        <section key={name}>
          <h2>{name}</h2>
          {list.length ? <div className="prods">{list.map((c) => <Card key={c.id} c={c} />)}</div> : <div className="empty">Nenhum.</div>}
        </section>
      ))}
    </>
  );
}
