/**
 * WhatsApp direto pelo Baileys (a mesma biblioteca que a Evolution usa por baixo), sem servidor extra.
 * - Sessão guardada no Supabase (tabela wa_auth): reinício do servidor não pede QR de novo.
 * - Roda dentro do processo do worker. O painel (Next) conversa com ele pela ponte em lib/wa-bridge.ts.
 * Só é usado quando EVOLUTION_URL não está definido.
 */
import makeWASocket, {
  BufferJSON, Browsers, DisconnectReason, fetchLatestBaileysVersion, initAuthCreds,
  makeCacheableSignalKeyStore, proto,
  type AuthenticationCreds, type GroupMetadata, type SignalDataSet, type SignalDataTypeMap, type WASocket,
} from "baileys";
import pino from "pino";
import { db } from "./db";
import { setBridge, type WaStatus } from "./wa-bridge";
import { attachEngagement, saveMembers } from "./engagement";
import { choicesFromHashes, pollByMsgId, saveVote } from "./poll";

const logger = pino({ level: process.env.WA_LOG_LEVEL || "warn" });
const log = (...a: unknown[]) => console.log(new Date().toISOString(), "[whatsapp]", ...a);

/* ── sessão no Supabase ───────────────────────────────────────────────────── */

const toJson = (v: unknown) => JSON.parse(JSON.stringify(v, BufferJSON.replacer));
const fromJson = <T>(v: unknown): T => JSON.parse(JSON.stringify(v), BufferJSON.reviver);

async function useSupabaseAuthState() {
  const { data: row } = await db.from("wa_auth").select("data").eq("id", "creds").maybeSingle();
  const creds: AuthenticationCreds = row ? fromJson(row.data) : initAuthCreds();

  const keys = {
    async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
      const out: { [id: string]: SignalDataTypeMap[T] } = {};
      if (!ids.length) return out;
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const { data, error } = await db.from("wa_auth").select("id,data").in("id", chunk.map((id) => `${type}-${id}`));
        if (error) throw new Error("wa_auth get: " + error.message);
        for (const r of data || []) {
          let value = fromJson<unknown>(r.data);
          if (type === "app-state-sync-key" && value) value = proto.Message.AppStateSyncKeyData.fromObject(value as object);
          out[(r.id as string).slice(type.length + 1)] = value as SignalDataTypeMap[T];
        }
      }
      return out;
    },
    async set(data: SignalDataSet) {
      const upserts: { id: string; data: unknown; updated_at: string }[] = [];
      const deletes: string[] = [];
      const now = new Date().toISOString();
      for (const type of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
        for (const [id, value] of Object.entries(data[type] || {})) {
          if (value) upserts.push({ id: `${type}-${id}`, data: toJson(value), updated_at: now });
          else deletes.push(`${type}-${id}`);
        }
      }
      for (let i = 0; i < upserts.length; i += 200) {
        const { error } = await db.from("wa_auth").upsert(upserts.slice(i, i + 200));
        if (error) throw new Error("wa_auth set: " + error.message);
      }
      for (let i = 0; i < deletes.length; i += 200) await db.from("wa_auth").delete().in("id", deletes.slice(i, i + 200));
    },
    async clear() { await db.from("wa_auth").delete().neq("id", "creds"); },
  };

  return {
    state: { creds, keys },
    saveCreds: async () => {
      const { error } = await db.from("wa_auth").upsert({ id: "creds", data: toJson(creds), updated_at: new Date().toISOString() });
      if (error) log("erro ao salvar sessão:", error.message);
    },
  };
}

async function clearSession() {
  await db.from("wa_auth").delete().neq("id", "");
}

/* ── conexão ──────────────────────────────────────────────────────────────── */

let sock: WASocket | null = null;
let status: WaStatus = { state: "connecting" };
let retries = 0;
let starting = false;
const groupCache = new Map<string, { meta: GroupMetadata; at: number }>();

export async function startWhatsApp(): Promise<void> {
  if (starting) return;
  starting = true;
  try {
    const { state, saveCreds } = await useSupabaseAuthState();
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
    sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      logger,
      browser: Browsers.ubuntu("Chrome"),
      markOnlineOnConnect: false,      // não aparece "online" o tempo todo e o celular continua recebendo notificação
      syncFullHistory: false, // só a sincronização mínima padrão (desligar tudo quebra o mapeamento de LIDs)
      generateHighQualityLinkPreview: false,
      cachedGroupMetadata: async (jid) => groupCache.get(jid)?.meta,
      // a enquete da semana: o WhatsApp pede a mensagem original (com a chave) para abrir cada voto
      getMessage: async (key) => {
        const poll = key.id ? await pollByMsgId(key.id).catch(() => null) : null;
        if (!poll) return undefined;
        return proto.Message.fromObject({
          messageContextInfo: { messageSecret: Buffer.from(poll.secret, "base64") },
          pollCreationMessageV3: { name: poll.question, options: poll.options.map((o) => ({ optionName: o.label })), selectableOptionsCount: 1 },
        });
      },
    });
    sock.ev.on("creds.update", saveCreds);
    attachEngagement(sock); // só lê reações, respostas, entradas e saídas (não envia nada)
    sock.ev.on("groups.update", (ups) => ups.forEach((u) => u.id && groupCache.delete(u.id)));
    sock.ev.on("messages.update", async (ups) => {
      for (const { key, update } of ups) {
        if (!update.pollUpdates?.length || !key.id) continue;
        const poll = await pollByMsgId(key.id).catch(() => null);
        if (!poll) continue;
        for (const pu of update.pollUpdates) {
          const voter = pu.pollUpdateMessageKey?.participant || pu.pollUpdateMessageKey?.remoteJid;
          if (!voter) continue;
          const choices = choicesFromHashes((pu.vote?.selectedOptions || []) as Uint8Array[], poll.options);
          await saveVote(poll.id, voter, choices).catch((e) => log("voto da enquete:", (e as Error).message));
        }
      }
    });

    sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
      if (qr) { status = { state: "qr", qr }; log("aguardando leitura do QR no painel (/whatsapp)"); }
      if (connection === "open") {
        retries = 0;
        status = { state: "open", me: sock?.user?.id?.split(":")[0] };
        log("conectado como", status.me);
        waGroups().catch(() => {}); // atualiza a lista de membros (com número) dos grupos
      }
      if (connection === "close") {
        const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        sock = null; starting = false;
        if (code === DisconnectReason.loggedOut) {
          log("desconectado pelo celular; limpando sessão e gerando novo QR");
          await clearSession();
          status = { state: "logged_out" };
          setTimeout(() => startWhatsApp(), 3000);
        } else {
          retries++;
          const wait = Math.min(60_000, 2000 * 2 ** Math.min(retries, 5));
          status = { state: "connecting", error: `conexão caiu (código ${code ?? "?"}); tentando de novo em ${Math.round(wait / 1000)}s` };
          log(status.error);
          setTimeout(() => startWhatsApp(), wait);
        }
      }
    });
  } catch (e) {
    starting = false;
    status = { state: "connecting", error: (e as Error).message };
    log("falha ao iniciar:", (e as Error).message);
    setTimeout(() => startWhatsApp(), 30_000);
  }
}

function requireOpen(): WASocket {
  if (!sock || status.state !== "open") throw new Error("WhatsApp não está conectado (abra /whatsapp no painel)");
  return sock;
}

/** Envia e devolve o id da mensagem (liga reações e respostas ao post) */
export async function waSend(jid: string, caption: string, imageUrl?: string): Promise<string | undefined> {
  const s = requireOpen();
  if (imageUrl) {
    try { return (await s.sendMessage(jid, { image: { url: imageUrl }, caption }))?.key.id ?? undefined; }
    catch (e) { log("imagem falhou, enviando só texto:", (e as Error).message); }
  }
  return (await s.sendMessage(jid, { text: caption }))?.key.id ?? undefined;
}

/** Resposta citando a mensagem de alguém (pedido no grupo) */
export async function waReply(jid: string, text: string, quote: { id: string; participant: string; text: string }, imageUrl?: string): Promise<string | undefined> {
  const s = requireOpen();
  const quoted = { key: { remoteJid: jid, id: quote.id, participant: quote.participant, fromMe: false }, message: { conversation: quote.text } };
  if (imageUrl) {
    try { return (await s.sendMessage(jid, { image: { url: imageUrl }, caption: text }, { quoted }))?.key.id ?? undefined; }
    catch (e) { log("imagem falhou, respondendo só com texto:", (e as Error).message); }
  }
  return (await s.sendMessage(jid, { text }, { quoted }))?.key.id ?? undefined;
}

/** Enquete com 1 escolha; devolve o id da mensagem (os votos chegam ligados a ele) */
export async function waPoll(jid: string, name: string, values: string[], secret: Uint8Array): Promise<string | undefined> {
  const m = await requireOpen().sendMessage(jid, { poll: { name, values, selectableCount: 1, messageSecret: secret } });
  return m?.key.id ?? undefined;
}

export async function waGroups(): Promise<{ id: string; subject: string; size?: number }[]> {
  const all = await requireOpen().groupFetchAllParticipating();
  const now = Date.now();
  for (const g of Object.values(all)) saveMembers(sock!, g.id, g.participants || []).catch(() => {});
  return Object.values(all).map((g) => {
    groupCache.set(g.id, { meta: g, at: now });
    return { id: g.id, subject: g.subject, size: g.participants?.length };
  });
}

export async function waLogout() {
  try { await sock?.logout(); } catch { /* já desconectado */ }
  await clearSession();
  status = { state: "logged_out" };
  sock = null; starting = false;
  setTimeout(() => startWhatsApp(), 2000);
}

/** Expõe o WhatsApp para o painel (mesmo processo) */
setBridge({
  status: () => status,
  send: waSend,
  poll: waPoll,
  reply: waReply,
  groups: waGroups,
  logout: waLogout,
});
