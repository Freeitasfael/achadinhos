import { chromium } from "playwright";

/**
 * Rode UMA vez no seu computador (com tela): `npm run ml:login`
 * Faça login no Mercado Livre na janela que abrir e aperte ENTER no terminal.
 * Depois copie o arquivo ml-session.json para a VPS.
 */
const browser = await chromium.launch({ headless: false });
const ctx = await browser.newContext({ locale: "pt-BR" });
const page = await ctx.newPage();
await page.goto("https://www.mercadolivre.com.br/afiliados/linkbuilder");
console.log("Faça login na janela e, quando o gerador de links aparecer, aperte ENTER aqui.");
await new Promise((r) => process.stdin.once("data", r));
await ctx.storageState({ path: process.env.ML_STORAGE_STATE || "./ml-session.json" });
console.log("Sessão salva em ml-session.json");
await browser.close();
process.exit(0);
