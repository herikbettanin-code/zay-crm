// Agente Comercial — recebe a mensagem do WhatsApp comercial, registra o lead (Etapa 2a)
// e RESPONDE o cliente com inteligência (Etapa 2b). Reaproveita 100% a camada do CRM (repo.ts).
// Regras: nunca duplica negócio; a resposta nunca inventa preço/prazo (isso está no prompt).

import {
  acharPorWhatsapp, upsertEmpresa, upsertContato, criarNegocio, registrarInteracao,
  negocioAbertoDoContato, registrarMensagemWa, historicoNegocio, definirAtendimentoHumano,
} from '@/lib/crm/repo';
import { parseEventoWa, type WaWebhookBody, type EventoWa } from './webhook';
import { enviarTexto, evoConfigured } from './evolution';
import { gerarRespostaComercial, type HistItem } from './cerebro';
import { claudeConfigured } from './claude';
import { extrairDemanda, demandaUtil, valePenaExtrair } from './extrair';
import { upsertItemDemanda, notificarMatchesQualificados, demandaDoNegocio } from '@/lib/comercial/repo';
import { registrarMidiaRecebida, anexarObjeto } from '@/lib/atendimento/repo';
import { enviarPushAtendimento } from '@/lib/push';
import { baixarMidiaEvolution, guardarMidia, type MidiaBaixada } from '@/lib/atendimento/midia';
import { origemDoLead } from './origem';
import { avancarEtapaPorEvidencia } from './etapa';
import { marcarRespostaCliente } from './seguimento';
import { sttConfigurada, transcrever } from '@/lib/voz/elevenlabs';

const MAX_RESUMO = 500;

export interface ResultadoWa {
  ok: boolean;
  acao: 'novo_lead' | 'nova_oportunidade' | 'interacao' | 'ignorado' | 'erro';
  contatoId?: number;
  negocioId?: number;
  respondido?: boolean;
  motivo?: string;
}

function nomeExibicao(evt: EventoWa): string {
  return evt.pushName && evt.pushName.trim() ? evt.pushName.trim() : `WhatsApp ${evt.numero}`;
}

export async function processarWebhookComercial(body: WaWebhookBody): Promise<ResultadoWa> {
  const evt = parseEventoWa(body);
  if (!evt) return { ok: true, acao: 'ignorado', motivo: 'sem mensagem válida' };
  if (evt.ehGrupo) return { ok: true, acao: 'ignorado', motivo: 'mensagem de grupo' };
  if (!evt.numero) return { ok: true, acao: 'ignorado', motivo: 'sem número' };

  // Mensagem SAINDO pelo WhatsApp comercial (fromMe): ou é eco da própria ZAY (já registramos o id ao enviar),
  // ou é um VENDEDOR respondendo na mão. Se for o vendedor, a ZAY se cala nesta conversa (handoff).
  if (evt.fromMe) {
    const registrada = await registrarMensagemWa({ instancia: evt.instancia, remoteJid: evt.remoteJid, messageId: evt.messageId, fromMe: true, pushName: evt.pushName, texto: evt.texto });
    if (!registrada) return { ok: true, acao: 'ignorado', motivo: 'eco da própria ZAY' };
    // Mensagem nossa que NÃO foi a ZAY que mandou → um vendedor assumiu.
    const alvo = (await acharPorWhatsapp(evt.numero)) as { contato_id: number } | null;
    if (alvo?.contato_id) {
      const aberto = await negocioAbertoDoContato(alvo.contato_id);
      if (aberto && !aberto.atendimento_humano) {
        await definirAtendimentoHumano(aberto.id, true);
        const resumoH = evt.texto ? (evt.texto.length > MAX_RESUMO ? evt.texto.slice(0, MAX_RESUMO) + '…' : evt.texto) : '(mensagem do vendedor)';
        await registrarInteracao({ contato_id: alvo.contato_id, negocio_id: aberto.id, canal: 'whatsapp', direcao: 'enviada', por: 'humano', resumo: resumoH });
        return { ok: true, acao: 'interacao', negocioId: aberto.id, motivo: 'vendedor assumiu — ZAY pausada nesta conversa' };
      }
    }
    return { ok: true, acao: 'ignorado', motivo: 'mensagem nossa (sem negócio aberto)' };
  }

  if (!evt.texto && !evt.temMidia) return { ok: true, acao: 'ignorado', motivo: 'sem conteúdo' };

  // Idempotência: se já processamos essa mensagem recebida (reenvio do webhook), não faz de novo.
  const nova = await registrarMensagemWa({
    instancia: evt.instancia, remoteJid: evt.remoteJid, messageId: evt.messageId,
    fromMe: evt.fromMe, pushName: evt.pushName, texto: evt.texto,
  });
  if (!nova) return { ok: true, acao: 'ignorado', motivo: 'mensagem repetida' };

  // Mídia: baixa UMA vez (reusada para transcrição e para guardar no MinIO).
  let midiaBaixada: MidiaBaixada | null = null;
  if (evt.temMidia) midiaBaixada = await baixarMidiaEvolution(evt.messageId, evt.remoteJid).catch(() => null);

  // ÁUDIO do lead: a Luara OUVE (transcreve) e trata como texto. A resposta é SEMPRE por texto — nunca por voz.
  let texto = evt.texto;
  if (!texto && evt.tipoMidia === 'audio' && midiaBaixada && sttConfigurada()) {
    try {
      texto = await transcrever(new Uint8Array(midiaBaixada.bytes), midiaBaixada.mime || 'audio/ogg');
    } catch (e) {
      console.error('[comercial] transcrição do áudio do lead falhou:', e);
    }
  }

  const baseTxt = texto || (evt.temMidia ? `[${evt.tipoMidia ?? 'imagem'}]` : '');
  const trecho = baseTxt.length > MAX_RESUMO ? baseTxt.slice(0, MAX_RESUMO) + '…' : baseTxt;
  const nome = evt.pushName && evt.pushName.trim() ? evt.pushName.trim() : undefined;
  // Origem pelos códigos da campanha (E1/E2/V1/V2) na primeira mensagem (texto ou áudio transcrito).
  const { origem: origemLead } = origemDoLead(texto);

  // ---------- Etapa 2a: identificar/criar o lead e registrar a mensagem recebida ----------
  let empresaId = 0;
  let contatoId: number;
  let negocioId: number;
  let acao: ResultadoWa['acao'];
  let atendimentoHumano = false;

  const existente = (await acharPorWhatsapp(evt.numero)) as
    | { contato_id: number; empresa_id: number | null }
    | null;

  if (existente?.contato_id) {
    contatoId = existente.contato_id;
    const aberto = await negocioAbertoDoContato(contatoId);
    if (aberto) {
      // Mesma oportunidade em aberto → só registra a nova mensagem (não duplica negócio).
      negocioId = aberto.id;
      empresaId = existente.empresa_id ?? 0;
      atendimentoHumano = aberto.atendimento_humano;
      acao = 'interacao';
      await registrarInteracao({ empresa_id: empresaId || undefined, contato_id: contatoId, negocio_id: negocioId, canal: 'whatsapp', direcao: 'recebida', por: 'cliente', resumo: trecho });
    } else {
      // Contato conhecido, mas sem negócio aberto → nova oportunidade.
      empresaId = existente.empresa_id ?? await upsertEmpresa({ nome_fantasia: nomeExibicao(evt), origem: origemLead, whatsapp: evt.numero });
      if (!existente.empresa_id) await upsertContato({ empresa_id: empresaId, whatsapp: evt.numero });
      negocioId = await criarNegocio({ empresa_id: empresaId, contato_id: contatoId, titulo: `Lead WhatsApp — ${nomeExibicao(evt)}`, etapa: 'Novo lead', origem: origemLead, criado_por: 'ia' });
      acao = 'nova_oportunidade';
      await registrarInteracao({ empresa_id: empresaId, contato_id: contatoId, negocio_id: negocioId, canal: 'whatsapp', direcao: 'recebida', por: 'cliente', resumo: `Lead recebido pelo WhatsApp comercial (${origemLead}). ${trecho}` });
    }
  } else {
    // Número novo → cria empresa + contato + negócio em "Novo lead".
    empresaId = await upsertEmpresa({ nome_fantasia: nomeExibicao(evt), origem: origemLead, whatsapp: evt.numero });
    contatoId = await upsertContato({ empresa_id: empresaId, nome, whatsapp: evt.numero, principal: true });
    negocioId = await criarNegocio({ empresa_id: empresaId, contato_id: contatoId, titulo: `Lead WhatsApp — ${nomeExibicao(evt)}`, etapa: 'Novo lead', origem: origemLead, criado_por: 'ia' });
    acao = 'novo_lead';
    await registrarInteracao({ empresa_id: empresaId, contato_id: contatoId, negocio_id: negocioId, canal: 'whatsapp', direcao: 'recebida', por: 'cliente', resumo: `Lead recebido pelo WhatsApp comercial (${origemLead}). ${trecho}` });
  }

  // ---------- Etapa 2a-bis: foto/mídia recebida (guarda no MinIO privado) ----------
  // Aditivo e à prova de falha: se o download falhar, a interação fica marcada como
  // "[imagem]" pendente e a conversa segue normal.
  if (evt.temMidia) {
    try {
      const iaId = await registrarMidiaRecebida({ negocioId, contatoId, empresaId: empresaId || undefined, tipo: evt.tipoMidia ?? 'imagem' });
      const midia = midiaBaixada; // já baixada acima (reuso, sem baixar de novo)
      if (midia) {
        const objeto = await guardarMidia(negocioId, iaId, midia);
        await anexarObjeto(iaId, objeto, midia.mime, evt.tipoMidia ?? 'imagem');
      }
    } catch (e) {
      console.error('[comercial] mídia recebida falhou:', e);
    }
  }

  // ---------- Reaquecimento: se havia um follow-up pendente e o cliente respondeu, marca a recuperação ----------
  try { await marcarRespostaCliente(negocioId); } catch { /* best-effort, nunca quebra o atendimento */ }

  // ---------- Push: avisa os vendedores do atendimento (se configurado) ----------
  try {
    const corpoPush = texto && trecho ? trecho : (evt.temMidia ? '📷 enviou uma mídia' : 'Nova mensagem');
    void enviarPushAtendimento(negocioId, nomeExibicao(evt), corpoPush);
  } catch { /* push é best-effort, nunca quebra o atendimento */ }

  // ---------- Etapa 2b: responder o cliente ----------
  // Só responde a mensagens de TEXTO, se um vendedor NÃO assumiu e o WhatsApp comercial está configurado.
  let respondido = false;
  if (!atendimentoHumano && evoConfigured() && texto) {
    try {
      const hist = (await historicoNegocio(negocioId)) as HistItem[];
      // 1 ou 2 mensagens curtas e COMPLETAS (nunca fragmento truncado).
      const mensagens = await gerarRespostaComercial({ nome, mensagem: texto, historico: hist });
      for (const msg of mensagens) {
        if (!msg) continue;
        const env = await enviarTexto(evt.numero, msg);
        // Registra o id de cada mensagem enviada, pra o "eco" dela no webhook não virar "vendedor assumiu".
        if (env.messageId) {
          await registrarMensagemWa({ instancia: evt.instancia, remoteJid: evt.remoteJid, messageId: env.messageId, fromMe: true, texto: msg }).catch(() => {});
        }
        await registrarInteracao({ empresa_id: empresaId || undefined, contato_id: contatoId, negocio_id: negocioId, canal: 'whatsapp', direcao: 'enviada', por: 'ia', resumo: msg });
        respondido = true;
      }
    } catch (e) {
      // Se a resposta falhar, o lead já está salvo. Não quebra o fluxo.
      console.error('[comercial] falha ao responder:', e);
    }
  }

  // ---------- Etapa 2c: extrair a demanda estruturada e cruzar ----------
  // Roda DEPOIS de responder (não atrasa o cliente). Nunca quebra o fluxo.
  // Só quando um vendedor não assumiu a conversa e o Claude está configurado.
  if (!atendimentoHumano && claudeConfigured() && valePenaExtrair(texto)) {
    try {
      // Não gasta mais IA depois que o negócio saiu da fase de coleta.
      const atual = await demandaDoNegocio(negocioId);
      const faseColeta = !atual || !['direcionado', 'negociacao', 'ganho', 'perdido'].includes(atual.status);
      if (faseColeta) {
        const histAtual = (await historicoNegocio(negocioId)) as HistItem[];
        const demanda = await extrairDemanda({ mensagem: texto, historico: histAtual });
        if (demandaUtil(demanda)) {
          const item = await upsertItemDemanda({
            empresa_id: empresaId || undefined, contato_id: contatoId, negocio_id: negocioId, demanda,
          });
          if (item.id) await notificarMatchesQualificados(item.id);
        }
      }
    } catch (e) {
      console.error('[comercial] extração/cruzamento falhou:', e);
    }
  }

  // ---------- Etapa 2d: a Luara avança o funil por evidência ----------
  // Determinístico, sem IA extra. Só com IA no comando; só empurra pra frente; nunca fecha venda.
  if (!atendimentoHumano && texto) {
    try {
      await avancarEtapaPorEvidencia(negocioId, valePenaExtrair(texto));
    } catch (e) {
      console.error('[comercial] avanço de etapa falhou:', e);
    }
  }

  return { ok: true, acao, contatoId, negocioId, respondido };
}
