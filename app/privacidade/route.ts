/** Política de privacidade (pública; exigida pela Meta). Mudou o que o sistema guarda? Atualize aqui. */
import { contactHtml, publicPage } from "@/lib/public-page";

export const dynamic = "force-dynamic";

export async function GET() {
  const contact = await contactHtml();
  return publicPage("Política de privacidade", `
<p class="mut">Atualizada em 22 de dezembro de 2026.</p>
<p>Esta página explica quais dados o PLIM — Grupo de Ofertas e o seu sistema, o Achadinhos, guardam e para quê. Não vendemos dados de ninguém.</p>

<h2>Quem visita a página do grupo ou abre um link de oferta</h2>
<ul>
<li>Guardamos o tipo de aparelho, a data e, na página do grupo, de onde a visita veio (por exemplo, do Instagram).</li>
<li>Usamos um cookie com um número aleatório, válido por até 1 ano, só para não contar a mesma pessoa duas vezes. Ele não traz nome nem telefone.</li>
<li>Nos links de oferta, guardamos também as informações do navegador. O endereço IP serve só para descobrir a cidade aproximada e é apagado depois disso.</li>
</ul>

<h2>Quem participa do grupo de WhatsApp</h2>
<ul>
<li>Guardamos o identificador do WhatsApp, o número e o nome do perfil, quando o WhatsApp informa, e as datas de entrada e saída.</li>
<li>Guardamos também reações, respostas, votos em enquetes e os pedidos de produto feitos no grupo. Isso serve para responder aos pedidos e escolher ofertas melhores.</li>
</ul>

<h2>Quem conecta uma conta do Instagram</h2>
<ul>
<li>A conexão é feita no site da Meta, entrando com o Instagram ou o Facebook. Nunca recebemos nem guardamos a sua senha.</li>
<li>Guardamos o nome de usuário, os números de identificação da conta e a autorização de acesso, que fica criptografada.</li>
<li>Usamos esses dados só para mostrar a conta conectada e publicar nela o conteúdo escolhido no sistema.</li>
<li>Apagamos esses dados quando você desconecta a conta no sistema, quando a Meta nos avisa que o acesso foi retirado ou quando você pede.</li>
</ul>

<h2>Com quem os dados passam</h2>
<p>Usamos empresas de tecnologia para o sistema funcionar: Render (servidor), Supabase (banco de dados), ipgeolocation.io (cidade aproximada), WhatsApp e Instagram (Meta). Elas podem guardar dados fora do Brasil. Ao abrir uma oferta, você vai para o site da loja, que segue a política dela.</p>

<h2>Por quanto tempo</h2>
<p>Guardamos os dados enquanto o grupo funcionar ou até você pedir para apagar.</p>

<h2 id="apagar">Como ver ou apagar os seus dados</h2>
<ul>
<li><b>Instagram:</b> remova o Achadinhos na lista de apps conectados do seu portfólio empresarial, nas configurações da Meta, ou peça a exclusão como abaixo.</li>
<li><b>Outros dados:</b> peça ${contact}. Você pode pedir uma cópia, uma correção ou a exclusão, como garante a Lei Geral de Proteção de Dados (LGPD).</li>
</ul>`);
}
