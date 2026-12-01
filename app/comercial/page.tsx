import { revalidatePath } from 'next/cache';
import {
  resumo, matches, compradores, vendedores, compradoresSemVendedor, vendedoresSemComprador,
  abaixoDoMercado, demanda, oportunidadesAM, negociacoes, marketing, oportunidadeVirarTarefa,
} from '@/lib/comercial/repo';

// Painel comercial do Henrique — SÓ LEITURA + "virar tarefa". Protegido por senha no link (?k=...).
// Toda a inteligência vem de SQL (sem tokens de IA). Dados sempre frescos.
export const dynamic = 'force-dynamic';

type SP = { [k: string]: string | string[] | undefined };
const umValor = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? '' : v ?? '');

function brl(v: string | number | null | undefined) {
  if (v === null || v === undefined || v === '') return '—';
  return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
const m = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `${v} m`);

// ---- Server Action: transforma a oportunidade em tarefa comercial ----
async function criarTarefa(formData: FormData) {
  'use server';
  const k = String(formData.get('k') ?? '');
  const segredo = process.env.AUTONOMIA_SECRET?.trim();
  if (segredo && k !== segredo) return; // sem senha válida, não faz nada
  const descricao = String(formData.get('descricao') ?? '').trim();
  if (!descricao) return;
  const empresaId = Number(formData.get('empresa_id')) || undefined;
  const prazo = String(formData.get('prazo') ?? '').trim() || undefined;
  await oportunidadeVirarTarefa({ empresa_id: empresaId, descricao, prazo });
  revalidatePath('/comercial');
}

export default async function ComercialPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const k = umValor(sp.k);
  const segredo = process.env.AUTONOMIA_SECRET?.trim();
  if (segredo && k !== segredo) {
    return (
      <>
        <h1>Painel comercial</h1>
        <p className="erro">Acesso restrito. Abra o painel pelo seu link com a senha.</p>
      </>
    );
  }

  let erro = '';
  let R = { qualificadas: 0, a_confirmar: 0, sem_vendedor: 0, sem_comprador: 0 };
  let cruz: Record<string, unknown>[] = [], comp: Record<string, unknown>[] = [], vend: Record<string, unknown>[] = [];
  let semV: Record<string, unknown>[] = [], semC: Record<string, unknown>[] = [], abaixo: Record<string, unknown>[] = [];
  let dem: Record<string, unknown>[] = [], am: Record<string, unknown>[] = [], neg: Record<string, unknown>[] = [], mkt: Record<string, unknown>[] = [];
  try {
    const out = await Promise.all([
      resumo(), matches(), compradores(), vendedores(), compradoresSemVendedor(),
      vendedoresSemComprador(), abaixoDoMercado(), demanda(), oportunidadesAM(), negociacoes(), marketing(),
    ]);
    R = out[0] as typeof R;
    [cruz, comp, vend, semV, semC, abaixo, dem, am, neg, mkt] = out.slice(1) as unknown as Record<string, unknown>[][];
  } catch {
    erro = 'Não consegui conectar no banco. Confira o DATABASE_URL.';
  }
  if (erro) return (<><h1>Painel comercial</h1><p className="erro">{erro}</p></>);

  const badge = (s: string) => (
    <span className={`badge ${s === 'qualificada' ? 'ok' : 'warn'}`}>
      {s === 'qualificada' ? 'qualificada' : 'a confirmar'}
    </span>
  );

  return (
    <>
      <h1>Painel comercial — Henrique</h1>
      <p className="sub">Oportunidades de compra e venda (baús sider e alumínio ≤ 11 m). Atualiza sozinho.</p>

      <div className="cards">
        <div className="card"><div className="qtd">{R.qualificadas}</div><div className="rot">cruzamentos qualificados</div></div>
        <div className="card"><div className="qtd">{R.a_confirmar}</div><div className="rot">a confirmar</div></div>
        <div className="card"><div className="qtd">{R.sem_vendedor}</div><div className="rot">compradores sem vendedor</div></div>
        <div className="card"><div className="qtd">{R.sem_comprador}</div><div className="rot">vendedores sem comprador</div></div>
      </div>

      {/* CRUZAMENTOS COMPATÍVEIS */}
      <div className="bloco">
        <h2>Cruzamentos compatíveis</h2>
        {cruz.length === 0 ? <p className="vazio">Nenhum cruzamento ainda.</p> : (
          <table>
            <thead><tr><th>Situação</th><th>Score</th><th>Comprador</th><th>Vendedor</th><th>Medidas</th><th>Preço pedido</th><th>Por quê / falta</th><th>Virar tarefa</th></tr></thead>
            <tbody>
              {cruz.map((r, i) => (
                <tr key={i}>
                  <td>{badge(String(r.situacao))}</td>
                  <td><b>{String(r.score)}</b></td>
                  <td>{String(r.comprador_nome ?? '—')}<br /><span className="muted">{String(r.comprador_empresa ?? '')} · {String(r.uf_comprador ?? '')}</span></td>
                  <td>{String(r.vendedor_nome ?? '—')}<br /><span className="muted">{String(r.vendedor_empresa ?? '')} · {String(r.uf_vendedor ?? '')}</span></td>
                  <td>{m(r.comp_c)} ↔ {m(r.comp_v)}</td>
                  <td>{brl(r.preco_pedido as number)}</td>
                  <td><span className="muted">{String(r.justificativa ?? '')}</span>{r.faltando ? <><br /><span className="warn-txt">falta: {String(r.faltando)}</span></> : null}</td>
                  <td>
                    <form action={criarTarefa} className="mini-form">
                      <input type="hidden" name="k" value={k} />
                      <input type="hidden" name="empresa_id" value={String(r.comprador_empresa_id ?? '')} />
                      <input type="hidden" name="descricao" value={`Casar ${String(r.comprador_nome ?? 'comprador')} × ${String(r.vendedor_nome ?? 'vendedor')} — ${String(r.categoria)} ${m(r.comp_v)}. ${String(r.proxima_acao ?? '')}`} />
                      <input type="date" name="prazo" />
                      <button type="submit">Criar</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* DEMANDA → AGENCY MACHINE */}
      <div className="bloco">
        <h2>Inteligência de demanda (recomendações p/ o Agency Machine)</h2>
        {dem.length === 0 ? <p className="vazio">Sem gargalos de demanda no momento.</p> : (
          <table>
            <thead><tr><th>Categoria</th><th>Medida</th><th>UF</th><th>Compradores</th><th>Vendedores</th><th>Recomendação</th></tr></thead>
            <tbody>{dem.map((r, i) => (
              <tr key={i}><td>{String(r.categoria)}</td><td>{m(r.comprimento_m)}</td><td>{String(r.regiao_uf ?? '—')}</td><td><b>{String(r.compradores)}</b></td><td>{String(r.vendedores)}</td><td className="muted">{String(r.recomendacao)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {/* ABAIXO DO MERCADO */}
      <div className="bloco">
        <h2>Abaixo do preço de referência (compra/revenda)</h2>
        {abaixo.length === 0 ? <p className="vazio">Nada abaixo do mercado agora.</p> : (
          <table>
            <thead><tr><th>Vendedor</th><th>Categoria</th><th>Medida</th><th>Pedido</th><th>Referência</th><th>Desconto</th></tr></thead>
            <tbody>{abaixo.map((r, i) => (
              <tr key={i}><td>{String(r.contato ?? '—')} <span className="muted">{String(r.empresa ?? '')}</span></td><td>{String(r.categoria)}</td><td>{m(r.comprimento_m)}</td><td>{brl(r.preco_pedido as number)}</td><td>{brl(r.preco_mercado as number)}</td><td><b className="ok-txt">{String(r.desconto_pct)}%</b></td></tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {/* NEGOCIAÇÕES / MARGEM */}
      <div className="bloco">
        <h2>Negociações — margem estimada × realizada</h2>
        <p className="nota">Lucro líquido = venda − TODOS os custos (compra, reforma, transporte, impostos, comissão, outras). Não é venda − compra.</p>
        {neg.length === 0 ? <p className="vazio">Nenhuma operação registrada.</p> : (
          <table>
            <thead><tr><th>#</th><th>Categoria</th><th>Tipo</th><th>Status</th><th>Venda (est)</th><th>Custo (est)</th><th>Lucro líq. (est)</th><th>Lucro líq. (real)</th></tr></thead>
            <tbody>{neg.map((r, i) => (
              <tr key={i}><td>{String(r.id)}</td><td>{String(r.categoria ?? '—')}</td><td>{String(r.tipo ?? '—')}</td><td>{String(r.status)}</td><td>{brl(r.valor_venda_est as number)}</td><td>{brl(r.custo_total_est as number)}</td><td><b>{brl(r.lucro_liquido_est as number)}</b></td><td><b>{brl(r.lucro_liquido_real as number)}</b></td></tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {/* COMPRADORES / VENDEDORES */}
      <div className="bloco">
        <h2>Compradores procurando ({comp.length})</h2>
        {comp.length === 0 ? <p className="vazio">Nenhum.</p> : (
          <table>
            <thead><tr><th>Contato</th><th>Categoria</th><th>Medida</th><th>Faixa de preço</th><th>UF</th><th>Urgência</th><th>Status</th></tr></thead>
            <tbody>{comp.map((r, i) => (
              <tr key={i}><td>{String(r.contato ?? '—')} <span className="muted">{String(r.empresa ?? '')}</span></td><td>{String(r.categoria)}</td><td>{m(r.comprimento_m)}</td><td>{brl(r.preco_min as number)} – {brl(r.preco_max as number)}</td><td>{String(r.regiao_uf ?? '—')}</td><td>{String(r.urgencia ?? '—')}</td><td>{String(r.status)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <div className="bloco">
        <h2>Vendedores oferecendo ({vend.length})</h2>
        {vend.length === 0 ? <p className="vazio">Nenhum.</p> : (
          <table>
            <thead><tr><th>Contato</th><th>Categoria</th><th>Medida</th><th>Pedido</th><th>UF</th><th>Status</th></tr></thead>
            <tbody>{vend.map((r, i) => (
              <tr key={i}><td>{String(r.contato ?? '—')} <span className="muted">{String(r.empresa ?? '')}</span></td><td>{String(r.categoria)}</td><td>{m(r.comprimento_m)}</td><td>{brl(r.preco_pedido as number)}</td><td>{String(r.regiao_uf ?? '—')}</td><td>{String(r.status)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {/* LACUNAS */}
      <div className="bloco two">
        <div>
          <h2>Compradores sem vendedor</h2>
          {semV.length === 0 ? <p className="vazio">Nenhum.</p> : (
            <ul className="lista">{semV.map((r, i) => <li key={i}>{String(r.contato ?? '—')} — {String(r.categoria)} {m(r.comprimento_m)} <span className="muted">{String(r.regiao_uf ?? '')}</span></li>)}</ul>
          )}
        </div>
        <div>
          <h2>Vendedores sem comprador</h2>
          {semC.length === 0 ? <p className="vazio">Nenhum.</p> : (
            <ul className="lista">{semC.map((r, i) => <li key={i}>{String(r.contato ?? '—')} — {String(r.categoria)} {m(r.comprimento_m)} <span className="muted">{brl(r.preco_pedido as number)}</span></li>)}</ul>
          )}
        </div>
      </div>

      {/* AGENCY MACHINE + MARKETING */}
      <div className="bloco">
        <h2>Oportunidades do Agency Machine</h2>
        {am.length === 0 ? <p className="vazio">Nenhuma importada ainda.</p> : (
          <table>
            <thead><tr><th>#</th><th>Categoria</th><th>Hipótese</th><th>Origem</th></tr></thead>
            <tbody>{am.map((r, i) => <tr key={i}><td>{String(r.id)}</td><td>{String(r.categoria ?? '—')}</td><td className="muted">{String(r.hipotese ?? '')}</td><td>{String(r.origem ?? '—')}</td></tr>)}</tbody>
          </table>
        )}
      </div>
      <div className="bloco">
        <h2>Marketing — de onde vêm os leads</h2>
        {mkt.length === 0 ? <p className="vazio">Sem origem registrada.</p> : (
          <table>
            <thead><tr><th>Origem</th><th>Leads</th><th>Compradores</th><th>Vendedores</th><th>Qualificados</th><th>Ganhos</th></tr></thead>
            <tbody>{mkt.map((r, i) => <tr key={i}><td>{String(r.origem)}</td><td>{String(r.leads)}</td><td>{String(r.compradores)}</td><td>{String(r.vendedores)}</td><td><b>{String(r.qualificados)}</b></td><td>{String(r.ganhos)}</td></tr>)}</tbody>
          </table>
        )}
      </div>
    </>
  );
}
