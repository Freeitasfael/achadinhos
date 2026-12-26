import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { activeThemes } from "@/lib/season";
import { DEFAULT_PROMPT, parseTimes } from "@/lib/campaign-plan";
import { aiImagesOn } from "@/lib/aiimage";
import { AI_IMAGES_OFF } from "@/lib/ai";
import AutoRefresh from "../whatsapp/refresh";
export const dynamic = "force-dynamic";

const TZ = "America/Sao_Paulo";
const STATUS: Record<string, [string, string]> = {
  draft: ["Rascunho: esperando você aprovar", "pill"],
  approved: ["Aprovada: sai no horário", "pill ok"],
  sending: ["Enviando…", "pill"],
  sent: ["Enviada ✓", "pill ok"],
  canceled: ["Cancelada", "pill mut"],
  error: ["Falhou", "pill bad"],
};
const WEEK = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** "2026-12-11T19:00" no horário de Brasília → ISO */
function brToIso(local: string) { return new Date(`${local}:00-03:00`).toISOString(); }
function isoToBr(iso: string) {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  return p.replace(" ", "T");
}
const brDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const fail = (m: string) => redirect("/campanhas?erro=" + encodeURIComponent(m));

async function save(form: FormData) {
  "use server";
  const id = String(form.get("id") || "");
  const row = {
    title: String(form.get("title") || "").trim().slice(0, 80) || "Campanha",
    body: String(form.get("body") || "").trim().slice(0, 1000),
    send_at: brToIso(String(form.get("send_at"))),
  };
  if (row.body.length < 5) fail("O texto precisa ter pelo menos 5 letras.");
  // editar volta para rascunho: o que foi aprovado é exatamente o que sai
  if (id) await db.from("campaigns").update({ ...row, status: "draft" }).eq("id", id).in("status", ["draft", "approved", "canceled", "error"]);
  else await db.from("campaigns").insert(row);
  revalidatePath("/campanhas");
}
async function setStatus(form: FormData) {
  "use server";
  const to = String(form.get("to"));
  const from = to === "approved" ? ["draft"] : to === "canceled" ? ["draft", "approved"] : ["canceled", "error", "approved"];
  await db.from("campaigns").update({ status: to }).eq("id", String(form.get("id"))).in("status", from);
  revalidatePath("/campanhas");
}
// botão com formAction não pode ter name/value (o Next troca o name), então cada ação fixa o destino
async function approve(form: FormData) { "use server"; form.set("to", "approved"); await setStatus(form); }
async function cancel(form: FormData) { "use server"; form.set("to", "canceled"); await setStatus(form); }
async function toDraft(form: FormData) { "use server"; form.set("to", "draft"); await setStatus(form); }

/** Trocar a imagem: arquivo enviado do celular/computador */
async function uploadImage(form: FormData) {
  "use server";
  const id = String(form.get("id"));
  const file = form.get("image") as File | null;
  if (!file || !file.size) fail("Escolha uma imagem.");
  if (file!.size > 5 * 1024 * 1024) fail("Imagem grande demais (máx. 5 MB).");
  if (!/^image\/(jpeg|png|webp)$/.test(file!.type)) fail("Use JPG, PNG ou WEBP.");
  const path = `campanhas/${id}-${Date.now()}.${file!.type.split("/")[1].replace("jpeg", "jpg")}`;
  const up = await db.storage.from("posts").upload(path, Buffer.from(await file!.arrayBuffer()), { contentType: file!.type, upsert: true });
  if (up.error) fail(`Não deu para enviar: ${up.error.message}`);
  await db.from("campaigns").update({ image_url: db.storage.from("posts").getPublicUrl(path).data.publicUrl, image_status: "ok", status: "draft" })
    .eq("id", id).in("status", ["draft", "approved", "canceled", "error"]);
  revalidatePath("/campanhas");
}
/** Gerar outra imagem com a IA (pode mudar a descrição e o texto da imagem) */
async function regenImage(form: FormData) {
  "use server";
  if (!aiImagesOn()) fail(`Não gerou: ${AI_IMAGES_OFF}.`);
  await db.from("campaigns").update({
    image_prompt: String(form.get("image_prompt") || "").slice(0, 600) || null,
    image_text: String(form.get("image_text") || "").slice(0, 40) || null,
    image_status: "pending", status: "draft", error: null,
  }).eq("id", String(form.get("id"))).in("status", ["draft", "approved", "canceled", "error"]);
  revalidatePath("/campanhas");
}
async function removeImage(form: FormData) {
  "use server";
  await db.from("campaigns").update({ image_url: null, image_status: null, status: "draft" }).eq("id", String(form.get("id")))
    .in("status", ["draft", "approved", "canceled", "error"]);
  revalidatePath("/campanhas");
}
/** Aprova de uma vez todos os rascunhos com imagem pronta */
async function approveAll() {
  "use server";
  await db.from("campaigns").update({ status: "approved" }).eq("status", "draft").gte("send_at", new Date().toISOString())
    .or("image_status.is.null,image_status.neq.pending");
  revalidatePath("/campanhas");
}

/** Pedido para a IA: monta os rascunhos do período */
async function plan(form: FormData) {
  "use server";
  const prompt = String(form.get("prompt") || "").trim();
  const start = String(form.get("start") || "");
  const days = Number(form.get("days"));
  const times = parseTimes(String(form.get("times") || ""));
  if (prompt.length < 5) fail("Escreva o que você quer para esses dias.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) fail("Escolha a data de início.");
  if (!(days >= 1 && days <= 14)) fail("Escolha de 1 a 14 dias.");
  if (!times.length) fail("Coloque pelo menos um horário, ex.: 19:00");
  await db.from("campaign_plans").insert({ prompt: prompt.slice(0, 2000), start_date: start, days, times, with_images: form.get("images") === "on" });
  revalidatePath("/campanhas");
}
async function saveAuto(form: FormData) {
  "use server";
  const times = parseTimes(String(form.get("times") || ""));
  await db.from("settings").update({
    campaign_auto: form.get("auto") === "on", campaign_prompt: String(form.get("prompt") || "").trim().slice(0, 2000) || null,
    campaign_times: (times.length ? times : ["19:00"]).join(", "),
  }).eq("id", 1);
  revalidatePath("/campanhas");
}

type C = { id: string; title: string; body: string; image_url: string | null; image_prompt: string | null; image_text: string | null;
  image_status: string | null; send_at: string; status: string; error: string | null; sent_at: string | null };

export default async function Campanhas({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const [{ data: rows }, { data: plans }, { data: st }] = await Promise.all([
    db.from("campaigns").select("*").gte("send_at", since).order("send_at").limit(120),
    db.from("campaign_plans").select("*").order("created_at", { ascending: false }).limit(5),
    db.from("settings").select("campaign_auto, campaign_prompt, campaign_times").eq("id", 1).single(),
  ]);
  const all = (rows || []) as C[];
  const photosOn = aiImagesOn();
  const themes = activeThemes().map((t) => t.name).join(", ") || "nenhum tema agora";
  const today = brDay(new Date().toISOString());
  const upcoming = all.filter((c) => brDay(c.send_at) >= today);
  const past = all.filter((c) => brDay(c.send_at) < today).reverse();
  const byDay = new Map<string, C[]>();
  for (const c of upcoming) byDay.set(brDay(c.send_at), [...(byDay.get(brDay(c.send_at)) ?? []), c]);
  const busy = plans?.some((p) => p.status === "pending" || p.status === "running") || all.some((c) => c.image_status === "pending");
  const drafts = upcoming.filter((c) => c.status === "draft").length;
  const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: TZ });
  const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

  return (
    <>
      {busy && <AutoRefresh seconds={8} />}
      <h1>Campanhas e avisos</h1>
      <p className="mut">
        Mensagens que não são oferta: datas especiais, dicas, cupons e avisos. <b>Nada sai sem você aprovar.</b> Vão para os mesmos
        grupos que recebem as ofertas. Temas da estação agora: <b>{themes}</b>.
      </p>
      {erro && <div className="card bad" style={{ marginBottom: 12 }}>{erro}</div>}

      <form action={plan} className="card" style={{ display: "grid", gap: 10 }}>
        <h2 style={{ margin: 0 }}>✨ Planejar com IA</h2>
        <p className="mut" style={{ margin: 0 }}>Escreva o que você quer para os próximos dias. A IA monta o texto e a imagem de cada horário
          (usando as datas especiais, a enquete e os melhores produtos da fila) e deixa tudo como rascunho para você revisar e aprovar.</p>
        <textarea name="prompt" rows={3} required placeholder="Ex.: semana de Natal — presentes até R$ 50, lembrar do frete grátis da Shopee, 1 mensagem chamando para a enquete de segunda" />
        <div className="bfilters">
          <label>Começa em<input name="start" type="date" defaultValue={tomorrow} required /></label>
          <label>Quantos dias
            <select name="days" defaultValue="7">{Array.from({ length: 14 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d} dia{d > 1 ? "s" : ""}</option>)}</select>
          </label>
          <label>Horários por dia (até 3)<input name="times" defaultValue="19:00" placeholder="12:00, 19:00" /></label>
          <label style={{ flexDirection: "row", alignItems: "center", alignSelf: "end", color: "var(--text)" }}><input type="checkbox" name="images" defaultChecked={photosOn} disabled={!photosOn} /> gerar imagem{!photosOn && " (IA desligada)"}</label>
        </div>
        <div><button className="primary">Gerar rascunhos</button></div>
        {plans?.map((p) => (
          <div key={p.id} className="mut" style={{ fontSize: 12 }}>
            {p.status === "pending" || p.status === "running" ? "⏳ Gerando" : p.status === "done" ? "✓ Pronto" : "⚠ Falhou"}{" · "}
            {p.auto ? "automático · " : ""}{p.days} dia(s) a partir de {p.start_date.split("-").reverse().join("/")} · “{p.prompt.slice(0, 70)}”
            {p.error && <span className="bad"> — {p.error}</span>}
          </div>
        ))}
      </form>

      <details className="card" style={{ marginTop: 12 }}>
        <summary><b>🔁 Toda semana, automático</b> <span className={st?.campaign_auto ? "pill ok" : "pill"}>{st?.campaign_auto ? "ligado" : "desligado"}</span></summary>
        <form action={saveAuto} style={{ display: "grid", gap: 10, marginTop: 10 }}>
          <p className="mut" style={{ margin: 0 }}>Todo domingo às 18h a IA monta os rascunhos da semana seguinte (segunda a domingo) com o pedido abaixo.
            Você só revisa e aprova.</p>
          <label><input type="checkbox" name="auto" defaultChecked={!!st?.campaign_auto} /> ligado</label>
          <label>Pedido padrão da semana<textarea name="prompt" rows={3} defaultValue={st?.campaign_prompt || DEFAULT_PROMPT} /></label>
          <label>Horários por dia<input name="times" defaultValue={st?.campaign_times || "19:00"} /></label>
          <div><button>Salvar</button></div>
        </form>
      </details>

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, flex: 1 }}>Próximos dias</h2>
        {drafts > 0 && <form action={approveAll}><button className="primary">Aprovar todos os rascunhos ({drafts})</button></form>}
      </div>
      {!upcoming.length && <div className="empty">Nenhuma campanha marcada. Use o “Planejar com IA” acima ou crie uma à mão no fim da página.</div>}
      {[...byDay.entries()].map(([day, list]) => (
        <section key={day} style={{ marginTop: 14 }}>
          <h3 style={{ margin: "0 0 8px" }}>{WEEK[new Date(`${day}T12:00:00Z`).getUTCDay()]}, {day.slice(8, 10)}/{day.slice(5, 7)}{day === today ? " · hoje" : ""}</h3>
          <div className="camps">
            {list.map((c) => (
              <div key={c.id} className="card camp">
                <div className="cimg">
                  {c.image_status === "pending" ? <div className="cph">⏳ gerando imagem…</div>
                    : c.image_url ? <img src={c.image_url} alt="" /> : <div className="cph">sem imagem</div>}
                </div>
                <form action={save} style={{ display: "grid", gap: 8 }}>
                  <input type="hidden" name="id" value={c.id} />
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <b style={{ fontSize: 18 }}>{time(c.send_at)}</b>
                    <span className={STATUS[c.status]?.[1]}>{STATUS[c.status]?.[0] ?? c.status}</span>
                  </div>
                  <input name="title" defaultValue={c.title} style={{ fontWeight: 600 }} disabled={["sent", "sending"].includes(c.status)} />
                  <input name="send_at" type="datetime-local" defaultValue={isoToBr(c.send_at)} required disabled={["sent", "sending"].includes(c.status)} />
                  <textarea name="body" defaultValue={c.body} rows={6} disabled={["sent", "sending"].includes(c.status)} />
                  {c.error && <p className="bad" style={{ margin: 0 }}>{c.error}</p>}
                  {!["sent", "sending"].includes(c.status) && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button>Salvar</button>
                      {c.status === "draft" && <button className="primary" formAction={approve} disabled={c.image_status === "pending"}>Aprovar</button>}
                      {["draft", "approved"].includes(c.status) && <button formAction={cancel}>Cancelar</button>}
                      {["canceled", "error", "approved"].includes(c.status) && <button formAction={toDraft}>Voltar para rascunho</button>}
                    </div>
                  )}
                  {c.sent_at && <p className="mut" style={{ margin: 0 }}>Enviada às {time(c.sent_at)}.</p>}
                </form>
                {!["sent", "sending"].includes(c.status) && (
                  <details>
                    <summary className="mut">Imagem: trocar, gerar outra ou tirar</summary>
                    <form action={uploadImage} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="file" name="image" accept="image/jpeg,image/png,image/webp" required style={{ flex: "1 1 200px" }} />
                      <button>Enviar minha imagem</button>
                    </form>
                    <form action={regenImage} style={{ display: "grid", gap: 8, marginTop: 8 }}>
                      <input type="hidden" name="id" value={c.id} />
                      <label>Texto na imagem (até 4 palavras)<input name="image_text" defaultValue={c.image_text ?? ""} maxLength={40} /></label>
                      <label>Como deve ser a imagem<textarea name="image_prompt" rows={2} defaultValue={c.image_prompt ?? ""} /></label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button disabled={!photosOn} title={photosOn ? undefined : AI_IMAGES_OFF}>Gerar outra com IA</button>
                        {c.image_url && <button formAction={removeImage}>Sem imagem</button>}
                      </div>
                    </form>
                  </details>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}

      <h2>Nova mensagem à mão</h2>
      <form action={save} className="card" style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input name="title" placeholder="Nome interno, ex.: Natal – presentes até R$ 50" style={{ flex: "1 1 260px" }} />
          <input name="send_at" type="datetime-local" required />
        </div>
        <textarea name="body" rows={5} placeholder="Texto que vai para o grupo" required minLength={5} />
        <div><button className="primary">Criar rascunho</button></div>
      </form>

      {past.length > 0 && (
        <details style={{ marginTop: 20 }}>
          <summary className="mut">Já passaram (últimos 7 dias: {past.length})</summary>
          <table><tbody>{past.map((c) => (
            <tr key={c.id}><td>{c.image_url && <img className="th" src={c.image_url} alt="" />}</td><td>{c.title}</td>
              <td className="mut">{new Date(c.send_at).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
              <td><span className={STATUS[c.status]?.[1]}>{STATUS[c.status]?.[0]}</span></td></tr>
          ))}</tbody></table>
        </details>
      )}
    </>
  );
}
