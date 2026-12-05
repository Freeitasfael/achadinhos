import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { listWhatsAppGroups } from "@/lib/senders";
export const dynamic = "force-dynamic";

async function syncWhatsApp() {
  "use server";
  const groups = await listWhatsAppGroups();
  for (const g of groups) {
    await db.from("groups").upsert({ channel: "whatsapp", external_id: g.id, name: g.subject, members: g.size },
      { onConflict: "channel,external_id" });
  }
  revalidatePath("/grupos");
}
async function addTelegram(form: FormData) {
  "use server";
  await db.from("groups").upsert({ channel: "telegram", external_id: String(form.get("chat")), name: String(form.get("name")) },
    { onConflict: "channel,external_id" });
  revalidatePath("/grupos");
}
async function setQueue(form: FormData) {
  "use server";
  const group = String(form.get("group")); const queue = String(form.get("queue"));
  await db.from("queue_groups").delete().eq("group_id", group);
  if (queue) await db.from("queue_groups").insert({ group_id: group, queue_id: queue });
  revalidatePath("/grupos");
}
async function toggleGroup(form: FormData) {
  "use server";
  await db.from("groups").update({ active: form.get("active") !== "true" }).eq("id", String(form.get("group")));
  revalidatePath("/grupos");
}
async function addQueue(form: FormData) {
  "use server";
  await db.from("queues").insert({
    name: String(form.get("name")), niche: String(form.get("niche")) || null,
    min_interval_sec: Number(form.get("min")) * 60, max_interval_sec: Number(form.get("max")) * 60,
  });
  revalidatePath("/grupos");
}

export default async function Grupos() {
  const [{ data: groups }, { data: queues }] = await Promise.all([
    db.from("groups").select("*, queue_groups(queue_id)").order("name"),
    db.from("queues").select("*").order("name"),
  ]);
  return (
    <>
      <h1>Grupos e filas</h1>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <form action={syncWhatsApp}><button className="primary">🔄 Puxar grupos do WhatsApp</button></form>
        <form action={addTelegram} style={{ display: "flex", gap: 8 }}>
          <input name="name" placeholder="Nome do grupo Telegram" required />
          <input name="chat" placeholder="chat_id (ex: -100123...)" required />
          <button>+ Telegram</button>
        </form>
      </div>

      <h2>Grupos</h2>
      <table><thead><tr><th>Grupo</th><th>Canal</th><th>Membros</th><th>Fila</th><th></th></tr></thead>
        <tbody>{groups?.map((g) => (
          <tr key={g.id}>
            <td>{g.name}</td><td>{g.channel}</td><td>{g.members ?? "-"}</td>
            <td><form action={setQueue} style={{ display: "flex", gap: 6 }}>
              <input type="hidden" name="group" value={g.id} />
              <select name="queue" defaultValue={g.queue_groups?.[0]?.queue_id || ""}>
                <option value="">— sem fila (não recebe) —</option>
                {queues?.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
              </select><button>Salvar</button></form></td>
            <td><form action={toggleGroup}><input type="hidden" name="group" value={g.id} />
              <input type="hidden" name="active" value={String(g.active)} />
              <button>{g.active ? "⏸️ Pausar" : "▶️ Ativar"}</button></form></td>
          </tr>))}</tbody></table>

      <h2>Filas</h2>
      <table><thead><tr><th>Fila</th><th>Nicho</th><th>Intervalo</th><th>Horário</th><th>Próximo envio</th></tr></thead>
        <tbody>{queues?.map((q) => (
          <tr key={q.id}><td>{q.name}</td><td>{q.niche || "todos"}</td>
            <td>{q.min_interval_sec / 60}–{q.max_interval_sec / 60} min</td>
            <td>{q.active_from.slice(0, 5)}–{q.active_to.slice(0, 5)}</td>
            <td>{q.next_send_at ? new Date(q.next_send_at).toLocaleTimeString("pt-BR") : "-"}</td></tr>))}</tbody></table>
      <form action={addQueue} className="card" style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <input name="name" placeholder="Nome da fila" required />
        <input name="niche" placeholder="Nicho (palavra-chave, opcional)" />
        <input name="min" type="number" defaultValue={5} style={{ width: 80 }} /> a
        <input name="max" type="number" defaultValue={15} style={{ width: 80 }} /> min
        <button className="primary">+ Criar fila</button>
      </form>
    </>
  );
}
