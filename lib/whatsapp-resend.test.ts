import { describe, expect, it } from "vitest";
import { proto } from "baileys";
import { freshGroup, GROUP_CACHE_MS, packMessage, unpackMessage } from "./whatsapp";

describe("reenvio quando aparece 'Aguardando mensagem'", () => {
  it("mensagem com foto volta idêntica depois de guardada", () => {
    const msg = proto.Message.fromObject({ imageMessage: { caption: "🔥 Oferta", mediaKey: Buffer.from([1, 2, 3, 250]), fileLength: 123456, url: "https://mmg.whatsapp.net/x" } });
    const back = unpackMessage(JSON.parse(JSON.stringify(packMessage(msg))));
    expect(Buffer.from(back.imageMessage!.mediaKey!)).toEqual(Buffer.from([1, 2, 3, 250]));
    expect(back.imageMessage!.caption).toBe("🔥 Oferta");
    expect(Number(back.imageMessage!.fileLength)).toBe(123456);
    expect(proto.Message.encode(back).finish()).toEqual(proto.Message.encode(msg).finish());
  });
  it("lista de membros guardada vence em 5 minutos", () => {
    const now = Date.now();
    expect(freshGroup({ at: now - 60_000 }, now)).toBe(true);
    expect(freshGroup({ at: now - GROUP_CACHE_MS - 1 }, now)).toBe(false);
    expect(freshGroup(undefined, now)).toBe(false);
  });
});
