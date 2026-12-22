/** Termos de uso (público) */
import { contactHtml, publicPage } from "@/lib/public-page";

export const dynamic = "force-dynamic";

export async function GET() {
  const contact = await contactHtml();
  return publicPage("Termos de uso", `
<p class="mut">Atualizados em 22 de dezembro de 2026.</p>
<p>Estes termos valem para o PLIM — Grupo de Ofertas e para o sistema Achadinhos.</p>

<h2>O grupo de ofertas</h2>
<ul>
<li>Entrar no grupo é grátis, e você pode sair quando quiser.</li>
<li>Os links são de afiliado: quando você compra por eles, recebemos uma comissão da loja, sem custo a mais para você.</li>
<li>Não vendemos os produtos. A compra, a entrega, a troca e a garantia são com a loja.</li>
<li>Preços, cupons e estoque mudam a qualquer momento. Confira o valor final na página da loja.</li>
</ul>

<h2>A conexão com o Instagram</h2>
<ul>
<li>Só conecte uma conta sua ou que você tenha permissão para administrar.</li>
<li>O sistema publica na conta apenas o que for escolhido por quem a conectou, que é responsável pelo conteúdo e por seguir as regras do Instagram.</li>
<li>Você pode desconectar a conta quando quiser.</li>
<li>O serviço depende do Instagram e pode parar ou mudar se ele mudar as regras.</li>
</ul>

<h2>Dúvidas</h2>
<p>Fale com a gente ${contact}. Veja também a <a href="/privacidade">política de privacidade</a>.</p>`);
}
