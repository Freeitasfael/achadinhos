/**
 * Cidade e estado de quem clicou, pelo IP (IPGeolocation.io, plano grátis: 1.000 consultas/dia, uso comercial liberado).
 * O IP é apagado assim que vira cidade. Sem a chave IPGEO_KEY, o IP é apagado depois de 3 dias sem consultar.
 * Em celular no 4G a cidade pode sair a da operadora (aproximado).
 */
import { db } from "./db";

const PER_RUN = 25; // a cada 10 min → no máximo ~3.600/dia de capacidade, mas só consulta IP novo (cache)
const cache = new Map<string, { city: string | null; region: string | null }>();

async function lookup(ip: string, key: string) {
  if (cache.has(ip)) return cache.get(ip)!;
  const res = await fetch(`https://api.ipgeolocation.io/v2/ipgeo?apiKey=${encodeURIComponent(key)}&ip=${encodeURIComponent(ip)}&fields=location`);
  if (res.status === 429) throw new Error("limite diário do IPGeolocation atingido");
  if (!res.ok) return { city: null, region: null };
  const j = await res.json() as { location?: { city?: string; state_prov?: string }; city?: string; state_prov?: string };
  const loc = j.location ?? j;
  const out = { city: loc.city || null, region: loc.state_prov || null };
  cache.set(ip, out);
  return out;
}

export async function resolveGeo() {
  const key = process.env.IPGEO_KEY;
  if (!key) {
    // sem chave: não guarda IP para sempre
    await db.from("clicks").update({ ip: null, geo_status: "skip" }).eq("geo_status", "pending")
      .lt("clicked_at", new Date(Date.now() - 3 * 86400_000).toISOString());
    return;
  }
  const { data } = await db.from("clicks").select("id, ip").eq("geo_status", "pending").order("id").limit(PER_RUN);
  for (const c of data || []) {
    if (!c.ip) { await db.from("clicks").update({ geo_status: "skip" }).eq("id", c.id); continue; }
    const g = await lookup(c.ip, key);
    await db.from("clicks").update({ ...g, ip: null, geo_status: g.city || g.region ? "ok" : "skip" }).eq("id", c.id);
  }
}
