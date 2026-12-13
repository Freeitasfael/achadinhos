/**
 * Ponte entre o painel (Next) e o WhatsApp que roda no mesmo processo (server.ts).
 * O Next empacota o código do painel separado, então o estado fica em globalThis.
 * Este arquivo não importa o Baileys: o painel continua leve.
 */
export type WaStatus =
  | { state: "connecting"; error?: string }
  | { state: "qr"; qr: string }
  | { state: "open"; me?: string }
  | { state: "logged_out" };

export interface WaBridge {
  status(): WaStatus;
  send(jid: string, caption: string, imageUrl?: string): Promise<string | undefined>; // id da mensagem
  reply(jid: string, text: string, quote: { id: string; participant: string; text: string }, imageUrl?: string): Promise<string | undefined>;
  poll(jid: string, name: string, values: string[], secret: Uint8Array): Promise<string | undefined>; // enquete
  groups(): Promise<{ id: string; subject: string; size?: number }[]>;
  /** entra num grupo pelo código do link de convite (chat.whatsapp.com/CODIGO) */
  join?(code: string): Promise<{ id: string; subject: string }>;
  /** código do link de convite de um grupo nosso (o robô precisa ser admin) */
  inviteCode?(jid: string): Promise<string | undefined>;
  logout(): Promise<void>;
}

const KEY = "__achadinhosWhatsApp";
type G = typeof globalThis & { [KEY]?: WaBridge };

export function setBridge(b: WaBridge) { (globalThis as G)[KEY] = b; }
export function getBridge(): WaBridge | undefined { return (globalThis as G)[KEY]; }
