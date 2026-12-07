// Ferramentas de LEITURA do canal administrativo: quando o Herik pergunta algo que
// depende de dado real (saldo/anúncios do Meta, situação do CRM), buscamos AGORA e
// injetamos no contexto da ZAY. Assim ela responde com número real, nunca de memória.
// Tudo é SÓ LEITURA e reaproveita as funções que já existem (marketing/meta e autonomia/monitor).
import { query } from '@/lib/db';
import { metaConfigurada } from '@/lib/marketing/meta';
import { relatorioMarketing } from '@/lib/marketing/ciclo';
import { detectarProblemas } from '@/lib/autonomia/monitor';
import { resumoPixRecente } from '@/lib/recarga/fila';

// Pix / recarga: a ZAY deve reconhecer esta capacidade e o estado real dos pedidos.
const RX_PIX = /\b(pix|recarreg\w*|recarga|saldo|adicionar\s+(fundos|saldo)|cr[ée]dito|caiu|compens)/i;

export interface Consultas { marketing: boolean; crm: boolean }

const RX_MKT = /\b(saldo|desempenh|an[úu]ncio|campanha|criativo|cpl|custo\s*por\s*lead|investiment|gast[oa]|or[çc]ament|tr[áa]fego|\bads\b|meta|facebook|instagram|impress|alcance|resultado)/i;
const RX_CRM = /\b(crm|funil|pipeline|lead|contato|oportunidade|neg[óo]cio|proposta|cliente|atendiment|venda|vendedor|indicador|convers[ãa]o)/i;

/** Decide quais blocos de dado real buscar, a partir da mensagem do Herik. */
export function detectarConsultas(texto: string): Consultas {
  const t = texto || '';
  return { marketing: RX_MKT.test(t), crm: RX_CRM.test(t) };
}

const brl = (v: number | null | undefined): string =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Resumo do CRM AGORA: novos negócios, oportunidades abertas, por etapa, pendências, fechados no mês. */
export async function resumoCRM(): Promise<string> {
  try {
    const [geral] = await query<{
      novos_24h: string; novos_hoje: string; abertos: string; valor_aberto: string | null;
      sem_vendedor: string; ganhos_mes: string; valor_ganho_mes: string | null; perdidos_mes: string;
    }>(`
      SELECT
        count(*) FILTER (WHERE criado_em > now() - interval '24 hour')                        AS novos_24h,
        count(*) FILTER (WHERE criado_em::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date) AS novos_hoje,
        count(*) FILTER (WHERE status = 'aberto')                                              AS abertos,
        sum(valor_estimado) FILTER (WHERE status = 'aberto')                                   AS valor_aberto,
        count(*) FILTER (WHERE status = 'aberto' AND vendedor_id IS NULL)                       AS sem_vendedor,
        count(*) FILTER (WHERE status = 'ganho' AND fechado_em >= date_trunc('month', now()))   AS ganhos_mes,
        sum(valor_estimado) FILTER (WHERE status = 'ganho' AND fechado_em >= date_trunc('month', now())) AS valor_ganho_mes,
        count(*) FILTER (WHERE status = 'perdido' AND fechado_em >= date_trunc('month', now()))  AS perdidos_mes
      FROM negocios`);

    const etapas = await query<{ nome: string; n: string }>(`
      SELECT fe.nome, count(*) AS n
      FROM negocios n JOIN funil_etapas fe ON fe.id = n.etapa_id
      WHERE n.status = 'aberto'
      GROUP BY fe.nome, fe.ordem ORDER BY fe.ordem`);

    const problemas = await detectarProblemas();

    const linhasEtapa = etapas.length
      ? etapas.map((e) => `   - ${e.nome}: ${e.n}`).join('\n')
      : '   - (sem oportunidades abertas)';

    return [
      'CRM (agora):',
      `- Novos negócios: ${geral?.novos_hoje ?? 0} hoje, ${geral?.novos_24h ?? 0} nas últimas 24h`,
      `- Oportunidades abertas: ${geral?.abertos ?? 0} (valor estimado ${brl(geral?.valor_aberto != null ? Number(geral.valor_aberto) : null)})`,
      `- Sem vendedor responsável: ${geral?.sem_vendedor ?? 0}`,
      `- Fechados no mês: ${geral?.ganhos_mes ?? 0} ganhos (${brl(geral?.valor_ganho_mes != null ? Number(geral.valor_ganho_mes) : null)}) · ${geral?.perdidos_mes ?? 0} perdidos`,
      '- Por etapa:',
      linhasEtapa,
      `- Pendências que pedem atenção: ${problemas.length}`,
    ].join('\n');
  } catch (e) {
    return `CRM: não consegui consultar agora (${e instanceof Error ? e.message : 'falha'}).`;
  }
}

/** Monta o bloco de DADOS REAIS conforme a pergunta. Vazio se nada se aplica. */
export async function coletarContexto(texto: string): Promise<string> {
  const c = detectarConsultas(texto);
  const blocos: string[] = [];

  if (c.marketing) {
    if (!metaConfigurada()) {
      blocos.push('Marketing/Meta: integração de leitura não configurada neste ambiente.');
    } else {
      try {
        blocos.push(await relatorioMarketing());
      } catch (e) {
        blocos.push(`Marketing/Meta: não consegui consultar agora (${e instanceof Error ? e.message : 'falha'}).`);
      }
    }
  }

  if (c.crm) blocos.push(await resumoCRM());

  // Estado operacional do Pix (reconhecer capacidade + continuidade: "gerei um pix" -> "caiu?").
  if (RX_PIX.test(texto || '')) {
    try { blocos.push('ESTADO OPERACIONAL — ' + (await resumoPixRecente())); }
    catch (e) { blocos.push(`Pix: não consegui ler o estado agora (${e instanceof Error ? e.message : 'falha'}).`); }
  }

  return blocos.join('\n\n');
}
