import fs from "node:fs";
import { chromium, type BrowserContext } from "playwright";

/**
 * Rode UMA vez no seu computador (com tela): `npm run ml:login`
 * Abre o SEU Google Chrome (sem a marca de "navegador automatizado"), você faz login no Mercado Livre
 * e a sessão é salva só quando o login for confirmado. Depois copie o ml-session.json para a VPS.
 *
 * Dica: entre com e-mail/usuário + senha ou código. "Entrar com Google" costuma ser recusado em navegador automatizado.
 */
const OUT = process.env.ML_STORAGE_STATE || "./ml-session.json";
const PROFILE = "./.ml-profile"; // perfil separado do seu Chrome pessoal (fica fora do git)
const LINKBUILDER = "https://www.mercadolivre.com.br/afiliados/linkbuilder";

const loggedIn = async (ctx: BrowserContext) =>
  (await ctx.cookies("https://www.mercadolivre.com.br")).some((c) => c.name === "ssid" || c.name === "orguseridp");

let ctx: BrowserContext;
try {
  ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: "chrome",
    headless: false,
    locale: "pt-BR",
    viewport: null,
    ignoreDefaultArgs: ["--enable-automation"],
    args: ["--disable-blink-features=AutomationControlled", "--start-maximized"],
  });
} catch {
  console.log("Google Chrome não encontrado; usando o Chromium do Playwright.");
  ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: false, locale: "pt-BR", viewport: null,
    ignoreDefaultArgs: ["--enable-automation"], args: ["--disable-blink-features=AutomationControlled"],
  });
}

const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto(LINKBUILDER);
console.log("\n👉 Faça login no Mercado Livre na janela do Chrome que abriu.");
console.log("   Prefira e-mail/usuário + senha ou código (evite \"Entrar com Google\").");
console.log("   Eu detecto o login sozinho; não precisa apertar nada. (Ctrl+C para cancelar)\n");

const deadline = Date.now() + 15 * 60_000;
while (!(await loggedIn(ctx))) {
  if (Date.now() > deadline) { console.error("Tempo esgotado (15 min) sem login. Nada foi salvo."); await ctx.close(); process.exit(1); }
  await new Promise((r) => setTimeout(r, 2000));
}

console.log("✅ Login detectado. Abrindo o gerador de links para confirmar o acesso de afiliado...");
await new Promise((r) => setTimeout(r, 3000));
if (!/afiliados\/linkbuilder/.test(page.url())) await page.goto(LINKBUILDER).catch(() => {});
const hasBuilder = await page.locator("textarea").first().waitFor({ timeout: 20000 }).then(() => true, () => false);

await ctx.storageState({ path: OUT });
const n = (JSON.parse(fs.readFileSync(OUT, "utf8")).cookies || []).length;
console.log(`Sessão salva em ${OUT} (${n} cookies).`);
if (!hasBuilder) console.log("⚠️ Logado, mas o gerador de links não apareceu. Sua conta está aprovada no programa de afiliados?");
await ctx.close();
process.exit(0);
