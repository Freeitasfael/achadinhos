/**
 * Teste isolado da Shopee Open API (não grava nada, não envia nada).
 *   npm run test:shopee                  → busca "fone bluetooth"
 *   npm run test:shopee -- "air fryer"   → outra palavra
 * Precisa de SHOPEE_APP_ID e SHOPEE_SECRET no .env.
 */
import { collectShopee, shopeeEnabled, ShopeeError } from "../worker/collectors/shopee";
import { scoreOffer } from "../lib/trust";

const kw = process.argv[2] || "fone bluetooth";
const MIN = Number(process.env.MIN_TRUST_SCORE || 70);
const TERMS = ["réplica", "replica", "1ª linha", "primeira linha", "similar ao original", "aaa"];
const brl = (n?: number) => (n == null ? "-" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

if (!shopeeEnabled()) {
  console.error("Faltam SHOPEE_APP_ID e/ou SHOPEE_SECRET no .env. Quando a Open API for liberada, preencha e rode de novo.");
  process.exit(1);
}

try {
  const offers = await collectShopee(kw, 5);
  console.log(`Shopee OK: ${offers.length} ofertas para "${kw}"`);
  offers.forEach((o, i) => {
    const t = scoreOffer({ offer: o, blockedTerms: TERMS, sellerBlacklisted: false, priceHistory: [] });
    const verdict = t.blocked ? "🚫 BLOQUEADA" : t.score >= MIN ? "✅ APROVADA" : "❌ reprovada";
    console.log(`\n#${i + 1} ${o.title}`);
    console.log(`   ${brl(o.price)}${o.listPrice ? ` (antes ${brl(o.listPrice)})` : ""} · loja ${o.seller.name}${o.seller.isOfficial ? " (Mall)" : ""}`);
    console.log(`   afiliado: ${o.affiliateUrl}`);
    console.log(`   score: ${t.score} ${verdict} — ${t.reasons.join(" · ")}`);
  });
  process.exit(0);
} catch (e) {
  console.error(e instanceof ShopeeError ? `❌ ${e.message}` : e);
  process.exit(1);
}
