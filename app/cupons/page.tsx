import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { domainOk } from "@/lib/trust";
import { couponPost, type Coupon } from "@/lib/coupon";
import { dailyCouponPosts, postLink, themeImage } from "@/lib/coupons-auto";
import { resolveUrl } from "@/lib/radar";
import { shopeeEnabled, shopeeShortLink } from "@/worker/collectors/shopee";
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

async function saveAuto(form: FormData) {
  "use server";
  const hour = Math.min(20, Math.max(8, Number(form.get("hour")) || 11));
  await db.from("settings").update({ coupons_auto: form.get("auto") === "on", coupons_approve: form.get("approve") === "on", coupons_hour: hour }).eq("id", 1);
  revalidatePath("/cupons");
}
/** Qualquer link da Shopee (até de outro afiliado) vira link com o SEU código */
async function shopeeLink(form: FormData) {
  "use server";
  let url = String(form.get("url") || "").trim();
  const back = (q: string) => redirect("/cupons?" + q + "#seu-link");
  if (!/^https?:\/\/([a-z0-9-]+\.)*shopee\.com\.br\//i.test(url)) back("erroLink=" + encodeURIComponent("Cole um link da Shopee (shopee.com.br ou s.shopee.com.br)."));
  if (/\/\/s\.shopee\.com\.br\//i.test(url)) url = await resolveUrl(url); // link curto: descobre a página de verdade
  let link = "";
  try { link = await shopeeShortLink(url, ["grupo"]); }
  catch (e) { back("erroLink=" + encodeURIComponent("A Shopee não gerou o link: " + (e as Error).message)); }
  back("seuLink=" + encodeURIComponent(link) + "&pagina=" + encodeURIComponent(url));
}
/** Post curto "cupons do dia" com o seu link (vai como rascunho para Campanhas) */
async function shopeeLinkPost(form: FormData) {
  "use server";
  const link = String(form.get("link") || "");
  if (!/^https:\/\/s\.shopee\.com\.br\//.test(link)) redirect("/cupons");
  const body = String(form.get("body") || "").trim().replace("{link}", link);
  await db.from("campaigns").insert({ title: "Cupons Shopee (link)", body, kind: "cupom", status: "draft",
    send_at: new Date(Date.now() + 10 * 60_000).toISOString(), image_url: await themeImage("shopee") });
  redirect("/campanhas");
}
async function buildNow() {
  "use server";
  const n = await dailyCouponPosts(new Date(), true);
  redirect(n ? "/campanhas" : "/cupons?msg=" + encodeURIComponent("Nenhum cupom bom para postar agora."));
}
/** Trocar a imagem tema de uma loja (enviar arquivo) ou apagar para a IA gerar outra */
async function themeImg(form: FormData) {
  "use server";
  const store = String(form.get("store"));
  const { data: st } = await db.from("settings").select("coupon_images").eq("id", 1).single();
  const imgs = { ...((st?.coupon_images || {}) as Record<string, string>) };
  const file = form.get("image") as File | null;
  if (file && file.size) {
    if (file.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) redirect("/cupons?msg=" + encodeURIComponent("Use JPG, PNG ou WEBP até 5 MB."));
    const path = `cupons/${store}-${Date.now()}.${file.type.split("/")[1].replace("jpeg", "jpg")}`;
    const up = await db.storage.from("posts").upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: true });
    if (!up.error) imgs[store] = db.storage.from("posts").getPublicUrl(path).data.publicUrl;
  } else delete imgs[store]; // sem arquivo = "gerar outra" (a IA cria no próximo post)
  await db.from("settings").update({ coupon_images: imgs }).eq("id", 1);
  revalidatePath("/cupons");
}

async function toCampaign(form: FormData) {
  "use server";
  const { data: c } = await db.from("coupons").select("*").eq("id", String(form.get("id"))).single();
  if (!c) return;
  await db.from("campaigns").insert({
    title: `Cupom ${STORE[c.store]} ${c.code ?? c.title ?? ""}`.slice(0, 80),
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
      {c.code ? <span className="code">{c.code}</span> : <b>{c.title}</b>}
      {c.source === "radar" && <span className="mut" style={{ fontSize: 12 }}>👀 visto nos grupos de ofertas ({(c as Coupon & { seen_count?: number }).seen_count ?? 1}x hoje){c.link ? " · link de resgate já é o seu" : ""}</span>}
      {c.source === "auto" && <span className="mut" style={{ fontSize: 12 }}>🤖 achado pelo robô{c.code ? "" : " · sem código: é só Aplicar na loja"}{c.almost_gone ? " · ⚠️ esgotando" : ""}</span>}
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
        {c.source !== "auto" && <>
          <form action={mark}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="valid" /><button className="sm">Funciona</button></form>
          <form action={mark}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="invalid" /><button className="sm">Não funciona</button></form>
        </>}
        {c.link && <a className="sm" href={c.link} target="_blank" rel="noreferrer">Abrir</a>}
        {c.status === "valid" && !expired && (
          <form action={toCampaign}><input type="hidden" name="id" value={c.id} /><button className="sm primary">Postar no grupo</button></form>
        )}
        <form action={del}><input type="hidden" name="id" value={c.id} /><button className="sm ghost">Excluir</button></form>
      </div>
    </div>
  );
}

export default async function Cupons({ searchParams }: { searchParams: Promise<{ msg?: string; seuLink?: string; pagina?: string; erroLink?: string }> }) {
  const { msg, seuLink, pagina, erroLink } = await searchParams;
  const [{ data }, { data: st }, { data: prodRows }] = await Promise.all([
    db.from("coupons").select("*").order("created_at", { ascending: false }).limit(300),
    db.from("settings").select("coupons_auto, coupons_approve, coupons_hour, coupons_last, ml_coupons_at, coupon_images").eq("id", 1).single(),
    db.from("offers").select("id, price, coupon_price, coupon_text, post_text, status, created_at, products(title, image_url)")
      .not("coupon_text", "is", null).gte("created_at", new Date(Date.now() - 3 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(40),
  ]);
  type CP = { id: string; price: number; coupon_price: number | null; coupon_text: string; post_text: string | null; status: string; created_at: string; products: { title: string; image_url: string | null } | null };
  const withCoupon = (prodRows || []) as unknown as CP[];
  const imgs = (st?.coupon_images || {}) as Record<string, string>;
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
      <Head eyebrow="Grupo" title="Cupons" desc="O robô busca sozinho os cupons do Mercado Livre e as campanhas da Shopee, e lê os cupons que aparecem nos grupos que o Radar segue (sempre com o seu link). Os da Amazon você cadastra aqui. Tudo vira post em Campanhas." />
      {msg && <div className="card" style={{ marginBottom: 12 }}>{msg}</div>}

      <form action={saveAuto} className="card" style={{ display: "grid", gap: 10, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>🤖 Cupons automáticos</h2>
        <p className="mut" style={{ margin: 0 }}>
          <b>Mercado Livre:</b> o robô do seu PC lê a página de cupons a cada 6 horas{st?.ml_coupons_at ? ` (última: ${brDate(st.ml_coupons_at)})` : ""}.{" "}
          <b>Shopee:</b> campanhas oficiais (cupons, frete grátis) pela API de afiliados, já com o seu link, a cada 6 horas.{" "}
          <b>Amazon:</b> a Amazon não mostra cupons sem login, então cadastre abaixo os que achar.
        </p>
        <p className="mut" style={{ margin: 0 }}>Uma vez por dia, no horário abaixo, o robô monta 1 post por loja (Shopee, depois Mercado Livre, depois Amazon, 15 min entre eles) com a imagem de cada loja.</p>
        <div className="bfilters">
          <label style={{ flexDirection: "row", alignItems: "center", color: "var(--text)" }}><input type="checkbox" name="auto" defaultChecked={!!st?.coupons_auto} /> postar todo dia</label>
          <label>Horário<select name="hour" defaultValue={String(st?.coupons_hour ?? 11)}>{Array.from({ length: 13 }, (_, i) => i + 8).map((h) => <option key={h} value={h}>{h}h</option>)}</select></label>
          <label style={{ flexDirection: "row", alignItems: "center", color: "var(--text)" }}><input type="checkbox" name="approve" defaultChecked={!!st?.coupons_approve} /> já sai aprovado (sem eu revisar)</label>
        </div>
        <div className="row"><button className="primary">Salvar</button><button formAction={buildNow}>Montar os posts agora (rascunho)</button></div>
      </form>

      <details className="card" style={{ marginBottom: 16 }}>
        <summary><b>Imagem de cada loja</b> <span className="mut">(a IA cria uma na 1ª vez; você pode trocar)</span></summary>
        <div className="prods" style={{ marginTop: 10 }}>
          {Object.entries(STORE).map(([k, v]) => (
            <form key={k} action={themeImg} className="cupom" style={{ borderStyle: "solid" }}>
              <b className={`st-${k}`}>{v}</b>
              {imgs[k] ? <img src={imgs[k]} alt="" style={{ width: "100%", aspectRatio: 1, objectFit: "cover", borderRadius: 8 }} /> : <div className="mut">Ainda sem imagem: a IA cria no primeiro post.</div>}
              <input type="hidden" name="store" value={k} />
              <input type="file" name="image" accept="image/jpeg,image/png,image/webp" />
              <div className="row"><button className="sm">Enviar (ou, sem arquivo, gerar outra)</button></div>
            </form>
          ))}
        </div>
      </details>
      <section id="seu-link" className="card" style={{ marginBottom: 16, display: "grid", gap: 10 }}>
        <h2 style={{ margin: 0 }}>🔗 Link da Shopee com o seu código</h2>
        <p className="mut" style={{ margin: 0 }}>
          Viu um link bom de outro grupo (ex.: a página do 12.12 ou de cupons)? Cole aqui: o robô tira o código de afiliado da outra pessoa
          e gera o mesmo link com o <b>seu</b> — quem comprar por ele dá comissão para você.
        </p>
        {!shopeeEnabled() ? <p className="bad" style={{ margin: 0 }}>A Shopee ainda não está ligada (Integrações).</p> : (
          <form action={shopeeLink} className="row">
            <input name="url" required placeholder="https://s.shopee.com.br/... ou https://shopee.com.br/m/12-12" style={{ flex: "1 1 320px" }} />
            <button className="primary">Gerar meu link</button>
          </form>
        )}
        {erroLink && <p className="bad" style={{ margin: 0 }}>{erroLink}</p>}
        {seuLink && (
          <form action={shopeeLinkPost} style={{ display: "grid", gap: 8 }}>
            <div>Seu link: <a href={seuLink} target="_blank" rel="noreferrer"><b>{seuLink}</b></a>{pagina && <span className="mut"> · página: {pagina.slice(0, 80)}</span>}</div>
            <input type="hidden" name="link" value={seuLink} />
            <textarea name="body" rows={5} defaultValue={"🧡 *Últimos cupons do dia na Shopee!*\n\nAproveitem: pegue os cupons antes de fechar o carrinho 👇\n👉 {link}\n\n_Cupom tem limite de uso: pode esgotar rápido._"} />
            <div className="row"><button>Criar post com esse link (rascunho em Campanhas)</button></div>
          </form>
        )}
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>🎟️ Produtos com cupom aplicável <span className="mut" style={{ fontSize: 13, fontWeight: 400 }}>(Mercado Livre, últimos 3 dias)</span></h2>
        <p className="mut" style={{ marginTop: 0 }}>
          O robô do seu PC abre a página dos produtos aprovados (até 3 por rodada, para não forçar o ML) e vê se tem cupom. Quando tem, o post da oferta ganha a linha
          &quot;🎟️ Com cupom na página&quot; e o produto entra no post de cupons do ML — sempre com o <b>seu link de afiliado</b>, então dá comissão.
        </p>
        {!withCoupon.length ? <p className="mut">Nenhum ainda. Aparecem aqui depois das próximas coletas do ML.</p> : (
          <table><thead><tr><th>Produto</th><th>Preço</th><th>Com cupom</th><th>Status</th></tr></thead><tbody>
            {withCoupon.map((o) => (
              <tr key={o.id}>
                <td>{postLink(o.post_text) ? <a href={postLink(o.post_text)!} target="_blank">{o.products?.title?.slice(0, 70)}</a> : o.products?.title?.slice(0, 70)}</td>
                <td>{brl(Number(o.price))}</td>
                <td><b>{o.coupon_price ? brl(Number(o.coupon_price)) : "—"}</b><div className="mut" style={{ fontSize: 12 }}>{o.coupon_text.replace(/^🎟️\s*/, "").replace(/\*/g, "")}</div></td>
                <td className="mut">{({ queued: "na fila", sent: "enviado", approved: "aprovado", rejected: "fora" } as Record<string, string>)[o.status] ?? o.status}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </section>

      <div className="kpis" style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 8 }}>
        {groups.map(([name, list], i) => <div key={name} className={`card kpi${i === 0 ? " tagged" : ""}`}><div className="big">{list.length}</div><div className="lbl">{name.toLowerCase()}</div></div>)}
      </div>

      <h2>Novo cupom (Amazon ou outro que você achar)</h2>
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
