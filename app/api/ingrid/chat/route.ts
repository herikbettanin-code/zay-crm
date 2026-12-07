import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { sessaoValida, COOKIE_NOME } from '@/lib/ingrid/sessao';
import { detectarLancamentos, registrarLancamentos, estornarUltimo } from '@/lib/financeiro/lancar';
import { pedeEstorno } from '@/lib/financeiro/roteador';
import { detectarConfirmacao, confirmarRecorrencia } from '@/lib/financeiro/recorrencias';
import { detectarEdicaoMeta, aplicarMetaNegocio, detectarEdicaoPlano, aplicarStatusAcao, pedeDesfazer, desfazerUltima } from '@/lib/financeiro/edicao';
import { gerarRespostaIngrid } from '@/lib/financeiro/cerebro';
import { registrarMensagemAdmin, historicoAdmin } from '@/lib/admin/repo';
import { capturarMemoria } from '@/lib/memoria/captura';
import { donoNumero } from '@/lib/autonomia/alerta';

export const dynamic = 'force-dynamic';

// Chat da Ingrid DENTRO do painel. Mesma inteligência e MESMA memória/histórico do WhatsApp
// (grava em admin_mensagens no número do dono), então painel e WhatsApp ficam sincronizados.
// Protegido pela sessão do painel.
export async function POST(req: NextRequest) {
  const jar = await cookies();
  if (!sessaoValida(jar.get(COOKIE_NOME)?.value)) {
    return NextResponse.json({ ok: false, erro: 'não autenticado' }, { status: 401 });
  }
  let mensagem = '';
  try { mensagem = String(((await req.json()) as { mensagem?: unknown }).mensagem ?? '').trim(); } catch { /* corpo inválido */ }
  if (!mensagem) return NextResponse.json({ ok: false, erro: 'mensagem vazia' }, { status: 400 });

  const numero = donoNumero() || 'painel';
  await registrarMensagemAdmin({ numero, direcao: 'recebida', texto: mensagem }).catch(() => {});

  let resposta: string;
  const conf = await detectarConfirmacao(mensagem).catch(() => null);
  const edMeta = conf ? null : await detectarEdicaoMeta(mensagem).catch(() => null);
  const lancs = conf || edMeta ? [] : detectarLancamentos(mensagem);
  const edPlano = conf || edMeta || lancs.length ? null : await detectarEdicaoPlano(mensagem).catch(() => null);
  if (conf) {
    resposta = (await confirmarRecorrencia(conf.chave, conf.valor).catch(() => '')) || 'Não consegui confirmar o compromisso agora.';
  } else if (edMeta) {
    resposta = edMeta.tipo === 'meta'
      ? await aplicarMetaNegocio(edMeta, 'chat').catch(() => 'Não consegui alterar a meta agora.')
      : edMeta.motivo;
  } else if (lancs.length) {
    resposta = (await registrarLancamentos(lancs).catch(() => '')) || 'Não consegui registrar agora, pode repetir o valor?';
  } else if (edPlano) {
    resposta = edPlano.tipo === 'plano'
      ? await aplicarStatusAcao(edPlano.acaoId, edPlano.novoStatus, 'chat').catch(() => 'Não consegui atualizar a ação agora.')
      : 'De qual ação você fala? ' + edPlano.opcoes.map((o) => `• ${o.label}`).join('  ') + ' — me diz o negócio junto.';
  } else if (pedeDesfazer(mensagem)) {
    resposta = await desfazerUltima('chat').catch(() => 'Não consegui desfazer agora.');
  } else if (pedeEstorno(mensagem)) {
    resposta = await estornarUltimo().catch(() => 'Não consegui estornar agora.');
  } else {
    const hist = await historicoAdmin(numero, 20);
    try { resposta = await gerarRespostaIngrid({ mensagem, historico: hist }); }
    catch { resposta = 'Tive um problema aqui agora, pode tentar de novo?'; }
    if (mensagem.length >= 25) await capturarMemoria(mensagem, resposta).catch(() => {});
  }

  await registrarMensagemAdmin({ numero, direcao: 'enviada', texto: resposta }).catch(() => {});
  return NextResponse.json({ ok: true, resposta });
}
