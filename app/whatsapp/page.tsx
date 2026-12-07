import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { getBridge } from "@/lib/wa-bridge";
import AutoRefresh from "./refresh";
export const dynamic = "force-dynamic";

async function logout() {
  "use server";
  await getBridge()?.logout();
  revalidatePath("/whatsapp");
}

export default async function WhatsApp() {
  if (process.env.EVOLUTION_URL) {
    return (<><h1>WhatsApp</h1><p className="mut">Usando a Evolution API ({process.env.EVOLUTION_URL}). Conecte pelo /manager da Evolution.</p></>);
  }
  const b = getBridge();
  const st = b?.status();
  const qr = st?.state === "qr" ? await QRCode.toDataURL(st.qr, { margin: 1, width: 300 }) : null;

  return (
    <>
      <h1>WhatsApp</h1>
      {st?.state !== "open" && <AutoRefresh seconds={4} />}
      {!b && <div className="card bad">O WhatsApp não está rodando neste processo. No servidor, o comando é <code>npm run serve</code>.</div>}

      {st?.state === "open" && (
        <div className="card">
          <div className="big ok">✅ Conectado</div>
          <p className="mut">Número: {st.me}. Agora vá em <a href="/grupos" style={{ color: "var(--acc)" }}>Grupos e filas</a> e puxe os grupos.</p>
          <form action={logout}><button className="danger">Desconectar este número</button></form>
        </div>
      )}

      {st?.state === "qr" && qr && (
        <div className="card" style={{ display: "grid", gap: 12, justifyItems: "start" }}>
          <b>Leia com o celular do CHIP DEDICADO</b>
          <img src={qr} alt="QR do WhatsApp" width={300} height={300} style={{ background: "#fff", borderRadius: 12, padding: 8 }} />
          <p className="mut">No celular: WhatsApp → ⋮ (ou Configurações) → <b>Dispositivos conectados</b> → <b>Conectar um dispositivo</b>.
            O QR muda a cada ~20 s; esta página atualiza sozinha.</p>
        </div>
      )}

      {(st?.state === "connecting" || st?.state === "logged_out") && (
        <div className="card">
          <b>⏳ Conectando ao WhatsApp…</b>
          {st.state === "connecting" && st.error && <p className="mut">{st.error}</p>}
        </div>
      )}
    </>
  );
}
