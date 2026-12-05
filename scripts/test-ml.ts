/**
 * Teste isolado do robô do Mercado Livre (não grava nada no banco, não envia nada).
 *   npm run test:ml          → coleta 5 ofertas, pontua no antigolpe e gera os links de afiliado
 *   npm run test:ml -- 3     → só 3 ofertas
 */
import { CaptchaError, collectMercadoLivre, mlAffiliateLinks, mlEnabled } from "../worker/collectors/mercadolivre";
import { scoreOffer } from "../lib/trust";

const N = Number(process.argv[2] || 5);
const MIN = Number(process.env.MIN_TRUST_SCORE || 70);
const TERMS = ["réplica", "replica", "1ª linha", "primeira linha", "similar ao original", "aaa"];
const brl = (n?: number) => (n == null ? "-" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

if (!mlEnabled()) {
  console.error("ml-session.json não encontrado ou vazio. Rode antes: npm run ml:login");
  process.exit(1);
}

try {
  console.log(`Coletando ${N} ofertas do Mercado Livre...`);
  const offers = await collectMercadoLivre(N);
  if (!offers.length) throw new Error("Nenhuma oferta lida: os seletores da página de ofertas podem ter mudado.");

  console.log("Gerando links de afiliado no linkbuilder...");
  const links = await mlAffiliateLinks(offers.map((o) => o.url));

  offers.forEach((o, i) => {
    o.affiliateUrl = links[o.url];
    const t = scoreOffer({ offer: o, blockedTerms: TERMS, sellerBlacklisted: false, priceHistory: [] });
    const verdict = t.blocked ? "🚫 BLOQUEADA" : t.score >= MIN ? "✅ APROVADA" : "❌ reprovada";
    console.log(`\n#${i + 1} ${o.title}`);
    console.log(`   preço: ${brl(o.price)}${o.listPrice ? `  (antes ${brl(o.listPrice)})` : ""}`);
    console.log(`   vendedor: ${o.seller.name ?? "?"}${o.seller.isOfficial ? " · loja oficial" : ""}` +
      `${o.seller.rating ? ` · reputação≈${o.seller.rating}` : ""}${o.seller.sales ? ` · ${o.seller.sales} vendas` : ""}`);
    console.log(`   produto: nota ${o.productRating ?? "-"} · ${o.productSales ?? "-"} vendidos`);
    console.log(`   imagem: ${o.imageUrl ?? "-"}`);
    console.log(`   url: ${o.url}`);
    console.log(`   afiliado: ${o.affiliateUrl ?? "⚠️ não gerado"}`);
    console.log(`   score: ${t.score} ${verdict} — ${t.reasons.join(" · ")}`);
  });
  console.log("\n(Sem histórico de preço: o teste de falso desconto só atua a partir da 3ª coleta do mesmo produto.)");
  process.exit(0);
} catch (e) {
  console.error(e instanceof CaptchaError ? "ML pediu captcha/login. Renove a sessão: npm run ml:login" : e);
  process.exit(1);
}
