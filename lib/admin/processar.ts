// Processa a mensagem ADMINISTRATIVA (só chega aqui se ehAdmin() já aprovou na infraestrutura).
// ISOLADO do comercial: usa admin_mensagens, NUNCA cria lead/negócio nem toca no CRM comercial.
// Trata TEXTO e ÁUDIO: áudio é transcrito (ElevenLabs Scribe), entendido pelo cérebro, e respondido
// preferencialmente em áudio (ElevenLabs TTS) — com texto como garantia se a voz falhar.
import type { EventoWa } from '@/lib/agente/webhook';
import { enviarTexto, enviarAudio, obterBase64Midia, evoConfigured } from '@/lib/agente/evolution';
import { claudeConfigured } from '@/lib/agente/claude';
import { vozConfigurada, transcrever, sintetizar, MAX_TTS_CHARS } from '@/lib/voz/elevenlabs';
import { registrarMensagemAdmin, historicoAdmin } from './repo';
import { gerarRespostaAdmin } from './cerebro';
import { detectarPedidoPix } from '@/lib/recarga/comando';
import { enfileirarPix, conectorVivoRecentemente } from '@/lib/recarga/fila';
import { detectarPedidoMemoria } from '@/lib/memoria/comando';
import { memorizarExplicito, capturarMemoria } from '@/lib/memoria/captura';
import { esquecer } from '@/lib/memoria/zay';
import { ehParaIngrid, pedeEstorno } from '@/lib/financeiro/roteador';
import { detectarConfirmacao, confirmarRecorrencia } from '@/lib/financeiro/recorrencias';
import { detectarLancamentos, registrarLancamentos, estornarUltimo } from '@/lib/financeiro/lancar';
import { detectarEdicaoMeta, aplicarMetaNegocio, detectarEdicaoPlano, aplicarStatusAcao, pedeDesfazer, desfazerUltima } from '@/lib/financeiro/edicao';
import { gerarRespostaIngrid } from '@/lib/financeiro/cerebro';

export interface ResultadoAdmin {
  ok: boolean;
  acao: 'respondido' | 'recebida' | 'ignorado' | 'erro';
  respondido?: boolean;
  porAudio?: boolean;
  motivo?: string;
}

/** Baixa e transcreve o áudio recebido. Devolve '' se não der (sem voz, sem bytes ou falha). */
async function transcreverEntrada(evt: EventoWa): Promise<string> {
  if (!vozConfigurada()) return '';
  try {
    const midia = await obterBase64Midia({ id: evt.messageId, remoteJid: evt.remoteJid, fromMe: evt.fromMe });
    if (!midia.base64) return '';
    const bytes = Uint8Array.from(Buffer.from(midia.base64, 'base64'));
    return await transcrever(bytes, midia.mimetype ?? 'audio/ogg');
  } catch (e) {
    console.error('[admin] transcrição falhou:', e instanceof Error ? e.message : e);
    return '';
  }
}

/** Envia a resposta: em áudio quando a entrada foi áudio (com fallback texto). Sempre responde algo. */
async function responder(numero: string, texto: string, preferirAudio: boolean): Promise<{ respondido: boolean; porAudio: boolean }> {
  if (!evoConfigured()) return { respondido: false, porAudio: false };
  // Resposta longa demais para uma nota de voz íntegra → manda TEXTO completo (nunca áudio pela metade).
  if (preferirAudio && vozConfigurada() && texto.length <= MAX_TTS_CHARS) {
    try {
      const mp3 = await sintetizar(texto);
      const env = await enviarAudio(numero, Buffer.from(mp3).toString('base64'));
      if (env.status >= 200 && env.status < 300) {
        await registrarMensagemAdmin({ messageId: env.messageId, numero, direcao: 'enviada', texto: `[áudio] ${texto}` });
        return { respondido: true, porAudio: true };
      }
    } catch (e) {
      console.error('[admin] TTS/envio de áudio falhou, caindo para texto:', e instanceof Error ? e.message : e);
    }
  }
  const env = await enviarTexto(numero, texto);
  const ok = env.status >= 200 && env.status < 300;
  await registrarMensagemAdmin({ messageId: env.messageId, numero, direcao: 'enviada', texto });
  return { respondido: ok, porAudio: false };
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Enfileira o pedido de Pix para o CONECTOR LOCAL (navegador confiável no PC do Herik).
 * A Meta exige verificação de identidade (biometria) no billing, que só o PC dele resolve.
 * O código é gerado lá, validado no servidor e entregue por TEXTO. NUNCA paga.
 */
async function tratarPix(numero: string, valor: number): Promise<ResultadoAdmin> {
  try {
    await enfileirarPix(numero, valor);
  } catch (e) {
    console.error('[admin] enfileirarPix falhou:', e);
    await responder(numero, 'Tive um problema pra registrar seu pedido de Pix agora. Pode tentar de novo?', false);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'pix fila erro' };
  }
  const vivo = await conectorVivoRecentemente().catch(() => true);
  const aviso = vivo
    ? `Beleza! Pedi um Pix de ${brl(valor)} na Truckfort-Principal — te mando o código em instantes. (eu só gero, o pagamento é você).`
    : `Beleza! Registrei o pedido de Pix de ${brl(valor)}. ⚠️ O conector do seu PC parece desligado — ligue ele (ou o PC) que eu gero e te mando o código. (eu só gero, o pagamento é você).`;
  await responder(numero, aviso, false);
  return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'pix enfileirado' };
}

export async function processarAdmin(evt: EventoWa): Promise<ResultadoAdmin> {
  if (evt.ehGrupo) return { ok: true, acao: 'ignorado', motivo: 'mensagem de grupo' };
  if (evt.fromMe) return { ok: true, acao: 'ignorado', motivo: 'eco da própria ZAY' };
  if (!evt.texto && !evt.temMidia) return { ok: true, acao: 'ignorado', motivo: 'sem conteúdo' };

  // Entrada: texto direto, ou áudio transcrito. Outras mídias ficam para etapa seguinte.
  const entradaFoiAudio = !evt.texto && evt.tipoMidia === 'audio';
  let texto = evt.texto;
  if (entradaFoiAudio) texto = await transcreverEntrada(evt);

  // Registro idempotente na memória ISOLADA do admin (guarda o texto real / transcrição).
  const nova = await registrarMensagemAdmin({
    messageId: evt.messageId, numero: evt.numero, direcao: 'recebida',
    texto: texto || (entradaFoiAudio ? '[áudio sem transcrição]' : `[${evt.tipoMidia ?? 'mídia'}]`),
  });
  if (!nova) return { ok: true, acao: 'ignorado', motivo: 'mensagem repetida' };

  // Áudio que não deu para transcrever: não deixa sem retorno.
  if (entradaFoiAudio && !texto) {
    await responder(evt.numero, 'Opa, recebi seu áudio mas não consegui entender o que foi dito. Pode mandar de novo ou escrever?', false);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'áudio sem transcrição' };
  }

  // Outras mídias (imagem/vídeo/documento) ainda não tratadas nesta etapa.
  if (!texto) return { ok: true, acao: 'recebida', motivo: 'mídia recebida (tratamento na próxima etapa)' };

  // AÇÃO DIRETA: pedido de Pix de recarga ("gera um pix de R$ 300"). Gera o código e entrega por texto.
  // Vem ANTES do cérebro (não é pergunta, é ação). Nunca paga.
  const pedidoPix = detectarPedidoPix(texto);
  if (pedidoPix.ehPix && pedidoPix.valor != null) {
    return await tratarPix(evt.numero, pedidoPix.valor);
  }

  // AÇÃO DIRETA: pedido explícito de memória ("memoriza isso" / "esquece X"). Confirma SÓ após gravar.
  const pedMem = detectarPedidoMemoria(texto);
  if (pedMem.ehEsquecer) {
    const n = await esquecer(pedMem.conteudo || texto).catch(() => 0);
    await responder(evt.numero, n ? 'Pronto, esqueci isso.' : 'Não achei isso na memória pra esquecer.', entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'memória: esquecer' };
  }
  if (pedMem.ehMemorizar) {
    const assunto = await memorizarExplicito(pedMem.conteudo || texto).catch(() => '');
    await responder(evt.numero, assunto ? 'Guardado. Vou lembrar disso.' : 'Não entendi o que memorizar — me diz de novo?', entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'memória: memorizar' };
  }

  // CONFIRMAÇÃO DE RECORRÊNCIA ("paguei o aluguel", "recebi o pró-labore") — dá baixa no compromisso
  // existente (não cria 2ª despesa). Vem antes do lançamento pra não duplicar.
  const conf = await detectarConfirmacao(texto).catch(() => null);
  if (conf) {
    const msg = await confirmarRecorrencia(conf.chave, conf.valor).catch(() => '');
    await responder(evt.numero, msg || 'Não consegui confirmar o compromisso agora.', entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'ingrid: baixa recorrência' };
  }

  // EDIÇÃO DE META ("muda a meta mínima da rdtruck pra 20 mil") — exige "meta" + negócio + nível + valor.
  // Vem antes do lançamento porque contém valor. Reversível com "desfaz".
  const edMeta = await detectarEdicaoMeta(texto).catch(() => null);
  if (edMeta) {
    const msg = edMeta.tipo === 'meta'
      ? await aplicarMetaNegocio(edMeta, 'whatsapp').catch(() => 'Não consegui alterar a meta agora.')
      : edMeta.motivo;
    await responder(evt.numero, msg, entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'ingrid: edição meta' };
  }

  // REGISTRO FINANCEIRO INSTANTÂNEO (determinístico, sem IA → custo ~zero): "30 mercado",
  // "gastei 150 gasolina e 80 alimentação", "recebi 2 mil". Grava na hora; painel reflete no próximo load.
  const lancs = detectarLancamentos(texto);
  if (lancs.length) {
    const msg = await registrarLancamentos(lancs).catch(() => '');
    await responder(evt.numero, msg || 'Não consegui registrar agora, pode repetir o valor?', entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'ingrid: lançamento' };
  }

  // EDIÇÃO DO PLANO DE AÇÃO ("concluí a reativação das campanhas", "marca como feito X").
  // Depois do lançamento (status não tem valor). Ambíguo → pede pra especificar.
  const edPlano = await detectarEdicaoPlano(texto).catch(() => null);
  if (edPlano) {
    let msg: string;
    if (edPlano.tipo === 'plano') msg = await aplicarStatusAcao(edPlano.acaoId, edPlano.novoStatus, 'whatsapp').catch(() => 'Não consegui atualizar a ação agora.');
    else msg = 'De qual ação você fala? ' + edPlano.opcoes.map((o) => `• ${o.label}`).join('  ') + ' — me diz o negócio junto.';
    await responder(evt.numero, msg, entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'ingrid: edição plano' };
  }

  // DESFAZER a última alteração (meta ou plano).
  if (pedeDesfazer(texto)) {
    const msg = await desfazerUltima('whatsapp').catch(() => 'Não consegui desfazer agora.');
    await responder(evt.numero, msg, entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'ingrid: desfazer' };
  }

  // DEPARTAMENTO INGRID (financeiro): estorno ou pergunta/análise.
  if (pedeEstorno(texto)) {
    const msg = await estornarUltimo().catch(() => 'Não consegui estornar agora.');
    await responder(evt.numero, msg, entradaFoiAudio);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'ingrid: estorno' };
  }
  if (ehParaIngrid(texto) && claudeConfigured()) {
    const histIngrid = await historicoAdmin(evt.numero, 20);
    let resp: string;
    try { resp = await gerarRespostaIngrid({ mensagem: texto, historico: histIngrid }); }
    catch (e) { console.error('[ingrid] cérebro falhou:', e); resp = 'Tive um problema pra puxar o financeiro agora. Tenta de novo daqui a pouco?'; }
    const r = await responder(evt.numero, resp, entradaFoiAudio);
    if (texto.trim().length >= 25) await capturarMemoria(texto, resp).catch(() => { /* best-effort */ });
    return { ok: true, acao: 'respondido', respondido: r.respondido, porAudio: r.porAudio, motivo: 'ingrid' };
  }

  if (!claudeConfigured()) return { ok: true, acao: 'recebida', motivo: 'IA não configurada' };

  const historico = await historicoAdmin(evt.numero, 20);
  let resposta: string;
  try {
    resposta = await gerarRespostaAdmin({ mensagem: texto, historico });
  } catch (e) {
    console.error('[admin] cérebro falhou:', e);
    resposta = 'Opa, tive um problema aqui pra montar a resposta agora. Pode mandar de novo daqui a pouco?';
  }

  const r = await responder(evt.numero, resposta, entradaFoiAudio);

  // Captura automática de fatos duráveis (só em mensagens substantivas — evita custo/ruído à toa).
  if (texto.trim().length >= 25) {
    await capturarMemoria(texto, resposta).catch(() => { /* memória é best-effort, nunca quebra a resposta */ });
  }

  return { ok: true, acao: 'respondido', respondido: r.respondido, porAudio: r.porAudio };
}
