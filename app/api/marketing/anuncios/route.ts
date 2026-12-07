import { NextRequest, NextResponse } from 'next/server';
import { listarAnuncios, insightsPorAnuncio, metaConfigurada, type AnuncioMeta, type InsightAnuncio } from '@/lib/marketing/meta';
import { montarArvore, compararGeral, inicioTesteAM, CRITERIO_TESTE } from '@/lib/marketing/anuncios';
import { lerPeriodo } from '@/lib/marketing/periodo';
import { CacheTTL } from '@/lib/marketing/cache';
import { contexto, podeArea } from '@/lib/comercial/acesso';

export const dynamic = 'force-dynamic';

// Campanha → Conjunto → Anúncio. SÓ LEITURA, SEM IA (código + API da Meta direto). Nada é alterado na Meta.
//
// Controle de consumo (duas consultas separadas, cada uma com seu tempo de validade, compartilhadas entre todos os acessos):
// - Estrutura (nomes, status, criativos, conjuntos): muda pouco → vale 5 min.
// - Números do período: hoje e períodos abertos → 3 min; períodos fechados (ontem, datas no passado) → 60 min.
// - Pedidos iguais simultâneos viram UMA consulta (CacheTTL). ?forcar=1 ignora o cache, mas no máximo 1 vez a cada 60 s.
const TTL_ESTRUTURA = 5 * 60_000;
const TTL_ABERTO = 3 * 60_000;
const TTL_FECHADO = 60 * 60_000;
const INTERVALO_MIN_FORCAR = 60_000;

const cacheEstrutura = new CacheTTL<{ anuncios: AnuncioMeta[]; truncado: boolean }>(1);
const cacheNumeros = new CacheTTL<{ linhas: InsightAnuncio[]; truncado: boolean }>(30);
let ultimoForcar = 0;

// Aceita o segredo (cron: ?k= ou header) OU o cookie de sessão do site (navegador logado).
async function autorizado(req: NextRequest): Promise<boolean> {
  const seg = process.env.AUTONOMIA_SECRET?.trim();
  if (seg && (req.nextUrl.searchParams.get('k') === seg || req.headers.get('x-autonomia-key') === seg)) return true;
  return podeArea(await contexto(), 'marketing');
}

export async function GET(req: NextRequest) {
  if (!(await autorizado(req))) return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  if (!metaConfigurada()) return NextResponse.json({ ok: false, erro: 'Meta Ads ainda não configurado no servidor' });

  const sp = req.nextUrl.searchParams;
  const periodo = lerPeriodo(sp.get('periodo'), sp.get('de'), sp.get('ate'));
  const incluirPausados = sp.get('pausados') === '1';
  const forcar = sp.get('forcar') === '1' && Date.now() - ultimoForcar > INTERVALO_MIN_FORCAR;
  if (forcar) ultimoForcar = Date.now();

  try {
    const [est, num] = await Promise.all([
      cacheEstrutura.obter('estrutura', forcar ? 0 : TTL_ESTRUTURA, listarAnuncios),
      cacheNumeros.obter(periodo.chave, forcar ? 0 : periodo.fechado ? TTL_FECHADO : TTL_ABERTO, () => insightsPorAnuncio(periodo.params)),
    ]);
    const campanhas = montarArvore(est.valor.anuncios, num.valor.linhas, { incluirPausadosSemEntrega: incluirPausados });
    return NextResponse.json({
      ok: true,
      periodo: { codigo: periodo.codigo, rotulo: periodo.rotulo },
      avisoPeriodo: periodo.erro ?? null,
      consultadoEm: new Date(Math.min(est.ts, num.ts)).toISOString(),
      numerosEm: new Date(num.ts).toISOString(),
      estruturaEm: new Date(est.ts).toISOString(),
      doCache: est.doCache && num.doCache,
      incompleto: est.valor.truncado || num.valor.truncado,
      campanhas,
      comparacao: compararGeral(campanhas),
      inicioTesteAM: inicioTesteAM(campanhas),
      criterioTeste: CRITERIO_TESTE,
    });
  } catch (e) {
    const erro = e instanceof Error ? e.message : 'falha ao ler o Meta';
    // Recuperação: devolve o último dado bom marcado como desatualizado (não quebra o painel).
    const est = cacheEstrutura.ultimo('estrutura');
    const num = cacheNumeros.ultimo(periodo.chave);
    if (est && num) {
      const campanhas = montarArvore(est.valor.anuncios, num.valor.linhas, { incluirPausadosSemEntrega: incluirPausados });
      return NextResponse.json({
        ok: true, periodo: { codigo: periodo.codigo, rotulo: periodo.rotulo }, avisoPeriodo: periodo.erro ?? null,
        consultadoEm: new Date(Math.min(est.ts, num.ts)).toISOString(), numerosEm: new Date(num.ts).toISOString(), estruturaEm: new Date(est.ts).toISOString(),
        doCache: true, incompleto: est.valor.truncado || num.valor.truncado, campanhas, comparacao: compararGeral(campanhas),
        inicioTesteAM: inicioTesteAM(campanhas), criterioTeste: CRITERIO_TESTE,
        falhaMeta: erro, desatualizadoDesde: new Date(Math.min(est.ts, num.ts)).toISOString(),
      });
    }
    return NextResponse.json({ ok: false, erro });
  }
}
