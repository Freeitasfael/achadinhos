import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { keyStatus, setKey, SECRET_NAMES, SETTING_NAMES, applyKeysToEnv, type SecretName, type SettingName } from "@/lib/keys";
import { aiText, IMAGE_MODELS, PROVIDER_NAME, TEXT_MODELS, type ImageProvider, type TextProvider } from "@/lib/ai";
import { collectShopee } from "@/worker/collectors/shopee";
import { Head } from "@/lib/ui";
import { aiImagesToday, AI_DAILY_MAX_DEFAULT, dailyMax } from "@/lib/aiimage";
export const dynamic = "force-dynamic";

const ALL = [...SECRET_NAMES, ...SETTING_NAMES] as string[];
const back = (msg: string) => redirect("/integracoes?msg=" + encodeURIComponent(msg));

/** Salva o que veio preenchido. Segredo em branco = mantém o que já estava (a tela nunca mostra a chave) */
async function save(form: FormData) {
  "use server";
  for (const [k, v] of form.entries()) {
    if (!ALL.includes(k) || typeof v !== "string") continue;
    if ((SECRET_NAMES as readonly string[]).includes(k) && !v.trim()) continue;
    await setKey(k as SecretName | SettingName, v);
  }
  // caixas de ligar/desligar: desmarcada não vem no formulário
  if (form.has("has_COPY_AI")) await setKey("COPY_AI", form.get("COPY_AI") === "on" ? "on" : "off");
  revalidatePath("/integracoes");
  back("Salvo. O robô passa a usar em até 1 minuto.");
}
/** Botão das fotos com IA: vale na hora, sem precisar do "Salvar tudo" */
async function setAiPhotos(on: boolean) {
  "use server";
  await setKey("AI_IMAGES", on ? "on" : "off");
  revalidatePath("/", "layout");
  back(on ? "Fotos com IA ligadas. Cada foto criada é cobrada na sua conta da IA." : "Fotos com IA desligadas. Os posts vão só com a foto do produto.");
}
// botão com formAction não pode ter name/value (o Next troca o name): o nome vai preso na ação
async function erase(name: string) {
  "use server";
  if (ALL.includes(name)) await setKey(name as SecretName, "");
  revalidatePath("/integracoes");
}
async function testShopee() {
  "use server";
  await applyKeysToEnv();
  try { const r = await collectShopee("fone bluetooth", 1); back(r.length ? "✅ Shopee conectada: a API respondeu." : "A Shopee respondeu, mas sem produtos."); }
  catch (e) { if ((e as Error).message?.startsWith("NEXT_REDIRECT")) throw e; back(`⚠️ Shopee: ${(e as Error).message}`); }
}
async function testText() {
  "use server";
  await applyKeysToEnv();
  try { const t = await aiText("Responda só com a palavra: funcionando", 50); back(`✅ IA de texto respondeu: “${t.slice(0, 40)}”`); }
  catch (e) { if ((e as Error).message?.startsWith("NEXT_REDIRECT")) throw e; back(`⚠️ IA de texto: ${(e as Error).message.slice(0, 200)}`); }
}

function Logo({ store }: { store: "mercadolivre" | "shopee" | "amazon" | TextProvider }) {
  const s: Record<string, [string, string, string]> = {
    mercadolivre: ["#FFE600", "#2D3277", "ML"], shopee: ["#EE4D2D", "#fff", "S"], amazon: ["#131921", "#FF9900", "a"],
    anthropic: ["#D97757", "#fff", "C"], openai: ["#111", "#fff", "AI"], gemini: ["#4285F4", "#fff", "G"],
  };
  const [bg, fg, t] = s[store];
  return <span style={{ display: "inline-grid", placeItems: "center", width: 40, height: 40, borderRadius: 10, background: bg, color: fg, font: "800 16px/1 var(--sans, sans-serif)", flex: "none" }}>{t}</span>;
}
function Step({ ok, title, children }: { ok: boolean | null; title: string; children?: React.ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "26px 1fr", gap: 8, alignItems: "start" }}>
      <span style={{ fontSize: 18 }}>{ok === null ? "⚪" : ok ? "✅" : "⬜"}</span>
      <div style={{ display: "grid", gap: 6 }}><b>{title}</b>{children}</div>
    </div>
  );
}
const ago = (iso?: string | null) => (iso ? Date.now() - new Date(iso).getTime() : Infinity);

export default async function Integracoes({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const st = await keyStatus();
  const [{ data: ml }, { data: sh }, aiToday] = await Promise.all([
    db.from("products").select("created_at").eq("marketplace", "mercadolivre").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("products").select("created_at").eq("marketplace", "shopee").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    aiImagesToday().catch(() => null),
  ]);
  const has = (n: string) => st[n]?.source !== "nenhum";
  const val = (n: string) => st[n]?.value ?? "";
  const from = (n: string) => st[n]?.source === "env" ? <span className="mut" style={{ fontSize: 12 }}> (vindo do .env do servidor)</span> : null;
  const Secret = ({ name, label, ph }: { name: string; label: string; ph: string }) => (
    <label>{label}
      <div className="row">
        <input name={name} type="password" autoComplete="off" placeholder={has(name) ? `configurada ${st[name]?.hint ?? ""} — deixe em branco para manter` : ph} style={{ flex: 1 }} />
        {st[name]?.source === "painel" && <button className="sm ghost" formAction={erase.bind(null, name)}>Apagar</button>}
      </div>
      {from(name)}
    </label>
  );
  const textP = (val("TEXT_PROVIDER") || "anthropic") as TextProvider;
  const imageP = (val("IMAGE_PROVIDER") || "openai") as ImageProvider;
  const photosOn = val("AI_IMAGES") === "on";
  const mlOk = ago(ml?.created_at) < 6 * 3600_000, shOk = ago(sh?.created_at) < 6 * 3600_000;

  return (
    <>
      <Head eyebrow="Sistema" title="Integrações" desc="Conecte as lojas (para ganhar comissão) e a IA (para textos e imagens). Só o que é preciso, passo a passo." />
      {msg && <div className="card" style={{ marginBottom: 12 }}>{msg}</div>}
      <p className="mut">As chaves ficam guardadas <b>criptografadas</b> e nunca aparecem de volta na tela (só o final, para você conferir).</p>

      <form action={save} style={{ display: "grid", gap: 16 }}>
        <h2 style={{ margin: "8px 0 0" }}>1. Lojas</h2>

        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div className="row" style={{ gap: 12 }}><Logo store="mercadolivre" /><div><h3 style={{ margin: 0 }}>Mercado Livre</h3><span className="mut">a loja que mais vende no grupo</span></div></div>
          <Step ok={has("ML_TAG")} title="Ser afiliado do Mercado Livre">
            <span className="mut">Cadastre-se no <a href="https://www.mercadolivre.com.br/afiliados" target="_blank" rel="noreferrer">Programa de Afiliados</a>. A aprovação pode levar alguns dias.</span>
          </Step>
          <Step ok={has("ML_TAG")} title="Sua etiqueta">
            <span className="mut">No <a href="https://www.mercadolivre.com.br/afiliados/linkbuilder" target="_blank" rel="noreferrer">gerador de links</a>, é o nome em “Etiqueta em uso”.</span>
            <input name="ML_TAG" defaultValue={val("ML_TAG")} placeholder="ex.: seunome" />{from("ML_TAG")}
          </Step>
          <Step ok={mlOk} title="Robô do Mercado Livre ligado no seu computador">
            <span className="mut">O ML só aceita o robô num computador do Brasil. Uma vez só: no computador, rode <code>npm run ml:login</code> e entre na sua conta.
              Depois ele trabalha sozinho a cada 30 min. {mlOk ? "Está trazendo produtos ✓" : "Nenhum produto do ML nas últimas 6 horas."}</span>
          </Step>
        </div>

        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div className="row" style={{ gap: 12 }}><Logo store="shopee" /><div><h3 style={{ margin: 0 }}>Shopee</h3><span className="mut">produtos e campanhas pela API oficial</span></div></div>
          <Step ok={has("SHOPEE_APP_ID")} title="Ser afiliado da Shopee">
            <span className="mut">Cadastre-se em <a href="https://affiliate.shopee.com.br" target="_blank" rel="noreferrer">affiliate.shopee.com.br</a>.</span>
          </Step>
          <Step ok={has("SHOPEE_APP_ID") && has("SHOPEE_SECRET")} title="Pedir acesso à Open API e copiar o App ID e a Senha">
            <span className="mut">No painel de afiliados, abra <b>Open API</b> e peça o acesso. Quando liberar, aparecem o <b>App ID</b> e a <b>Senha (Secret)</b>: cole os dois aqui.</span>
            <label>App ID<input name="SHOPEE_APP_ID" defaultValue={val("SHOPEE_APP_ID")} inputMode="numeric" placeholder="ex.: 18312345678" />{from("SHOPEE_APP_ID")}</label>
            <Secret name="SHOPEE_SECRET" label="Senha (Secret)" ph="cole a senha da Open API" />
            <div><button className="sm" formAction={testShopee}>Testar conexão com a Shopee</button>{shOk && <span className="mut"> · trazendo produtos ✓</span>}</div>
          </Step>
        </div>

        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div className="row" style={{ gap: 12 }}><Logo store="amazon" /><div><h3 style={{ margin: 0 }}>Amazon</h3><span className="mut">você cola os links na tela Amazon; o robô põe a sua etiqueta</span></div></div>
          <Step ok={has("AMAZON_TAG")} title="Ser associado da Amazon">
            <span className="mut">Cadastre-se no <a href="https://associados.amazon.com.br" target="_blank" rel="noreferrer">Associados Amazon</a>.</span>
          </Step>
          <Step ok={has("AMAZON_TAG")} title="Seu ID de rastreamento">
            <span className="mut">Aparece no topo do painel de Associados (termina em -20).</span>
            <input name="AMAZON_TAG" defaultValue={val("AMAZON_TAG")} placeholder="ex.: seunome-20" />{from("AMAZON_TAG")}
          </Step>
        </div>

        <h2 style={{ margin: "8px 0 0" }}>2. Inteligência artificial</h2>
        <p className="mut" style={{ margin: 0 }}>Opcional. A IA escreve a chamada dos posts e as campanhas, e faz as fotos. Sem IA, o robô usa o título do produto e a foto da loja.</p>

        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div className="row" style={{ gap: 12 }}><Logo store={textP} /><h3 style={{ margin: 0 }}>Textos</h3></div>
          <input type="hidden" name="has_COPY_AI" value="1" />
          <label style={{ flexDirection: "row", alignItems: "center", color: "var(--text)" }}><input type="checkbox" name="COPY_AI" defaultChecked={val("COPY_AI") === "on"} /> usar IA na chamada dos posts</label>
          <div className="bfilters">
            <label>Quem escreve<select name="TEXT_PROVIDER" defaultValue={textP}>{Object.entries(PROVIDER_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Modelo<input name="TEXT_MODEL" list="text-models" defaultValue={val("TEXT_MODEL")} placeholder={TEXT_MODELS[textP][0]} /></label>
          </div>
          <datalist id="text-models">{Object.values(TEXT_MODELS).flat().map((m) => <option key={m} value={m} />)}</datalist>
          <span className="mut" style={{ fontSize: 13 }}>Em branco = o mais barato do provedor ({TEXT_MODELS[textP][0]}). Trocou de provedor? Troque ou apague o modelo também.</span>
          <div><button className="sm" formAction={testText}>Testar a IA de texto</button></div>
        </div>

        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div className="row" style={{ gap: 12 }}><Logo store={imageP} /><h3 style={{ margin: 0 }}>Imagens</h3></div>
          <div className="row" style={{ alignItems: "center", gap: 12 }}>
            <b>Criar fotos com IA</b>
            <span className={photosOn ? "pill ok" : "pill"}>{photosOn ? "ligado" : "desligado"}</span>
            <button className="sm" formNoValidate formAction={setAiPhotos.bind(null, !photosOn)}>{photosOn ? "Desligar" : "Ligar"}</button>
          </div>
          <span className="mut" style={{ fontSize: 13 }}>{photosOn
            ? "Cada foto criada é cobrada na sua conta da IA. Desligar vale para posts, campanhas e cupons."
            : "Os posts vão com a foto do produto, sem custo. Ligar vale para posts, campanhas e cupons, e cada foto criada é cobrada na sua conta da IA."}</span>
          <span className="mut" style={{ fontSize: 13 }}>Quando ligado, para economizar, a foto do post é feita só na hora de enviar e só nos posts que rendem mais: horário de pico, tema do dia, oferta forte e achado do dia. Os outros vão com a foto da loja.</span>
          <label>Máximo de fotos com IA por dia
            <div className="row" style={{ alignItems: "center" }}>
              <input name="AI_IMAGES_DAILY_MAX" type="number" min={0} step={1} inputMode="numeric" defaultValue={val("AI_IMAGES_DAILY_MAX")} placeholder={String(AI_DAILY_MAX_DEFAULT)} style={{ width: 110 }} />
              <span className="mut">{aiToday === null ? "não deu para contar as de hoje" : `feitas hoje: ${aiToday} de ${dailyMax(val("AI_IMAGES_DAILY_MAX") || undefined)}`}</span>
            </div>
          </label>
          <span className="mut" style={{ fontSize: 13 }}>Em branco = {AI_DAILY_MAX_DEFAULT}. Chegou no máximo, o resto do dia vai com a foto da loja. 0 = nenhuma.</span>
          <div className="bfilters">
            <label>Quem faz<select name="IMAGE_PROVIDER" defaultValue={imageP}><option value="openai">ChatGPT (OpenAI)</option><option value="gemini">Gemini (Google)</option></select></label>
            <label>Modelo<input name="IMAGE_MODEL" list="image-models" defaultValue={val("IMAGE_MODEL")} placeholder={IMAGE_MODELS[imageP][0]} /></label>
          </div>
          <datalist id="image-models">{Object.values(IMAGE_MODELS).flat().map((m) => <option key={m} value={m} />)}</datalist>
        </div>

        <div className="card" style={{ display: "grid", gap: 12 }}>
          <h3 style={{ margin: 0 }}>Chaves da IA</h3>
          <span className="mut">Só precisa da chave de quem você escolheu acima.</span>
          <div className="row" style={{ gap: 12, alignItems: "start" }}><Logo store="anthropic" /><div style={{ flex: 1 }}>
            <Secret name="ANTHROPIC_API_KEY" label="Claude (Anthropic)" ph="sk-ant-…" />
            <span className="mut" style={{ fontSize: 13 }}>Pegue em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> → API Keys.</span>
          </div></div>
          <div className="row" style={{ gap: 12, alignItems: "start" }}><Logo store="openai" /><div style={{ flex: 1 }}>
            <Secret name="OPENAI_API_KEY" label="ChatGPT (OpenAI)" ph="sk-…" />
            <span className="mut" style={{ fontSize: 13 }}>Pegue em <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">platform.openai.com/api-keys</a>.</span>
          </div></div>
          <div className="row" style={{ gap: 12, alignItems: "start" }}><Logo store="gemini" /><div style={{ flex: 1 }}>
            <Secret name="GEMINI_API_KEY" label="Gemini (Google)" ph="AIza…" />
            <span className="mut" style={{ fontSize: 13 }}>Pegue em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>.</span>
          </div></div>
        </div>

        <div style={{ position: "sticky", bottom: 12 }}><button className="primary">Salvar tudo</button></div>
      </form>
    </>
  );
}
