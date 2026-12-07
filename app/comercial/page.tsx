import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  resumo, matches, compradores, vendedores, compradoresSemVendedor, vendedoresSemComprador,
  abaixoDoMercado, demanda, oportunidadesAM, negociacoes, marketing, oportunidadeVirarTarefa,
} from '@/lib/comercial/repo';
import { autenticado, sair } from '@/lib/comercial/auth';
import { listar as listarNotif } from '@/lib/comercial/notificacoes';
import Fone from './Fone';

// Painel comercial do Henrique — SÓ LEITURA + "virar tarefa".
// Autenticação por cookie httpOnly (sem senha na URL). Inteligência por SQL (sem tokens de IA).
export const dynamic = 'force-dynamic';

function brl(v: string | number | null | undefined) {
  if (v === null || v === undefined || v === '') return '—';
  return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
const m = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `${v} m`);

// ---- Server Action: transforma a oportunidade em tarefa comercial ----
async function criarTarefa(formData: FormData) {
  'use server';
  if (!(await autenticado())) return; // só com sessão válida
  const descricao = String(formData.get('descricao') ?? '').trim();
  if (!descricao) return;
  const empresaId = Number(formData.get('empresa_id')) || undefined;
  const prazo = String(formData.get('prazo') ?? '').trim() || undefined;
  await oportunidadeVirarTarefa({ empresa_id: empresaId, descricao, prazo });
  revalidatePath('/comercial');
}

// ---- Server Action: sair (limpa o cookie) ----
async function logout() {
  'use server';
  await sair();
  redirect('/comercial/entrar');
}

export default async function ComercialPage() {
  if (!(await autenticado())) redirect('/comercial/entrar');

  let erro = '';
  let R = { qualificadas: 0, a_confirmar: 0, sem_vendedor: 0, sem_comprador: 0 };
  let cruz: Record<string, unknown>[] = [], comp: Record<string, unknown>[] = [], vend: Record<string, unknown>[] = [];
  let semV: Record<string, unknown>[] = [], semC: Record<string, unknown>[] = [], abaixo: Record<string, unknown>[] = [];
  let dem: Record<string, unknown>[] = [], am: Record<string, unknown>[] = [], neg: Record<string, unknown>[] = [], mkt: Record<string, unknown>[] = [];
  let notif: Record<string, unknown>[] = [];
  try {
    const out = await Promise.all([
      resumo(), matches(), compradores(), vendedores(), compradoresSemVendedor(),
      vendedoresSemComprador(), abaixoDoMercado(), demanda(), oportunidadesAM(), negociacoes(), marketing(),
      listarNotif({ limite: 15 }),
    ]);
    R = out[0] as typeof R;
    [cruz, comp, vend, semV, semC, abaixo, dem, am, neg, mkt, notif] = out.slice(1) as unknown as Record<string, unknown>[][];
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
      <div className="painel-topo">
        <h1>Painel comercial — Henrique</h1>
        <form action={logout}><button type="submit" className="btn-sair">Sair</button></form>
      </div>
      <p className="sub">Oportunidades de compra e venda (baús sider e alumínio ≤ 11 m). Atualiza sozinho.</p>

      <div className="cards">
        <div className="card"><div className="qtd">{R.qualificadas}</div><div className="rot">cruzamentos qualificados</div></div>
        <div className="card"><div className="qtd">{R.a_confirmar}</div><div className="rot">a confirmar</div></div>
        <div className="card"><div className="qtd">{R.sem_vendedor}</div><div className="rot">compradores sem vendedor</div></div>
        <div className="card"><div className="qtd">{R.sem_comprador}</div><div className="rot">vendedores sem comprador</div></div>
      </div>

      {/* CENTRAL DE NOTIFICAÇÕES */}
      <div className="bloco">
        <h2>Notificações e aprovações</h2>
        {notif.length === 0 ? <p className="vazio">Nenhuma notificação.</p> : (
          <table>
            <thead><tr><th>Prioridade</th><th>Categoria</th><th>Título</th><th>Status</th><th>Origem</th></tr></thead>
            <tbody>{notif.map((n, i) => (
              <tr key={i}>
                <td><span className={`badge ${n.prioridade === 'urgente' || n.prioridade === 'alta' ? 'warn' : 'ok'}`}>{String(n.prioridade)}</span></td>
                <td>{String(n.categoria)}</td>
                <td>{String(n.titulo)}<br /><span className="muted">{String(n.mensagem ?? '').slice(0, 120)}</span></td>
                <td>{String(n.status)}</td>
                <td className="muted">{String(n.origem_tarefa ?? '—')}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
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
            <thead><tr><th>Contato</th><th>Telefone</th><th>Categoria</th><th>Medida</th><th>Faixa de preço</th><th>UF</th><th>Urgência</th><th>Status</th></tr></thead>
            <tbody>{comp.map((r, i) => (
              <tr key={i}><td>{r.contato_id ? <a href={`/comercial/clientes/${String(r.contato_id)}`}>{String(r.contato ?? '—')}</a> : String(r.contato ?? '—')} <span className="muted">{String(r.empresa ?? '')}</span></td><td><Fone whatsapp={r.whatsapp as string} telefone={r.telefone as string} /></td><td>{String(r.categoria)}</td><td>{m(r.comprimento_m)}</td><td>{brl(r.preco_min as number)} – {brl(r.preco_max as number)}</td><td>{String(r.regiao_uf ?? '—')}</td><td>{String(r.urgencia ?? '—')}</td><td>{String(r.status)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <div className="bloco">
        <h2>Vendedores oferecendo ({vend.length})</h2>
        {vend.length === 0 ? <p className="vazio">Nenhum.</p> : (
          <table>
            <thead><tr><th>Contato</th><th>Telefone</th><th>Categoria</th><th>Medida</th><th>Pedido</th><th>UF</th><th>Status</th></tr></thead>
            <tbody>{vend.map((r, i) => (
              <tr key={i}><td>{r.contato_id ? <a href={`/comercial/clientes/${String(r.contato_id)}`}>{String(r.contato ?? '—')}</a> : String(r.contato ?? '—')} <span className="muted">{String(r.empresa ?? '')}</span></td><td><Fone whatsapp={r.whatsapp as string} telefone={r.telefone as string} /></td><td>{String(r.categoria)}</td><td>{m(r.comprimento_m)}</td><td>{brl(r.preco_pedido as number)}</td><td>{String(r.regiao_uf ?? '—')}</td><td>{String(r.status)}</td></tr>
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
        <p className="nota">Preço anunciado = <b>fato</b> (verificado na plataforma). Revenda e margem = <b>estimativa</b> (hipótese). Anúncio fora do ar sai dos disponíveis.</p>
        {am.length === 0 ? <p className="vazio">Nenhuma importada ainda.</p> : (
          <table>
            <thead><tr><th>Categoria</th><th>Situação</th><th>Fonte</th><th>Preço anunciado</th><th>Revenda (est.)</th><th>Margem (est.)</th><th>Verificado</th><th>Anúncio</th></tr></thead>
            <tbody>{am.map((r, i) => {
              const ativo = String(r.anuncio_status) === 'ativo';
              return (
                <tr key={i}>
                  <td>{String(r.categoria ?? '—')}</td>
                  <td>{ativo ? <span className="badge ok">disponível</span> : <span className="badge warn">encerrada</span>}</td>
                  <td>{String(r.fonte ?? '—')}</td>
                  <td><b>{brl(r.preco as number)}</b></td>
                  <td>{brl(r.revenda_min as number)}–{brl(r.revenda_max as number)} <span className="muted">(hipótese)</span></td>
                  <td>{brl(r.margem_min as number)}–{brl(r.margem_max as number)}</td>
                  <td className="muted">{String(r.verificado_em ?? '—')}</td>
                  <td>{r.link ? <a href={String(r.link)} target="_blank" rel="noreferrer">abrir</a> : '—'}</td>
                </tr>
              );
            })}</tbody>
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
