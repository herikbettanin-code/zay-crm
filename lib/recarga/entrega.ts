// Entrega do resultado de um Pix (gerado pelo conector local) ao Herik, pelo WhatsApp.
// A VALIDAÇÃO do código acontece AQUI, no servidor (confiável): o conector só traz o texto
// copiado; quem confere CRC/moeda/valor/beneficiário é o validarPix. Nunca paga.
import { enviarTexto } from '@/lib/agente/evolution';
import { validarPix } from './pix-emv';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export interface ResultadoConector {
  numero: string;
  valor: number;
  codigo?: string | null;
  erro?: string | null;
  etapa?: string | null;
  validade?: string | null;
}

/** Valida o código, monta a mensagem e envia por TEXTO. Devolve se enviou e se o código é válido. */
export async function entregarResultado(r: ResultadoConector): Promise<{ enviado: boolean; valido: boolean }> {
  // Falha vinda do conector (não chegou a copiar o código).
  if (!r.codigo) {
    const msg = r.erro
      ? `Não consegui concluir a geração do Pix no seu PC (etapa: ${r.etapa ?? '—'}). ${r.erro} Não gerei nenhuma cobrança.`
      : `Não consegui gerar o Pix agora no seu PC. Não gerei nenhuma cobrança.`;
    const env = await enviarTexto(r.numero, msg);
    return { enviado: env.status >= 200 && env.status < 300, valido: false };
  }

  const v = validarPix(r.codigo, r.valor);
  if (!v.valido) {
    const env = await enviarTexto(r.numero,
      `Gerei um código no seu PC, mas ele não passou na verificação (${v.problemas.join(' ')}). Por segurança NÃO vou te entregar. Pode tentar de novo?`);
    return { enviado: env.status >= 200 && env.status < 300, valido: false };
  }

  // Código válido: entrega o código sozinho (fácil de copiar) + detalhes.
  await enviarTexto(r.numero, r.codigo);
  const det = [
    `✅ Pix de ${brl(r.valor)} gerado (Truckfort-Principal).`,
    `Beneficiário: ${v.beneficiario || 'Facebook/Meta (EBANX)'}.`,
    r.validade ? `Validade: ${r.validade}.` : null,
    `⚠️ É Pix dinâmico: confira na tela do seu banco que o valor é ${brl(r.valor)} antes de pagar.`,
    `Pague pelo seu banco — eu não pago nem confirmo pagamento.`,
  ].filter(Boolean).join('\n');
  const env = await enviarTexto(r.numero, det);
  return { enviado: env.status >= 200 && env.status < 300, valido: true };
}
