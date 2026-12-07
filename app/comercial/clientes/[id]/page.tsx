import Link from 'next/link';
import { exigirAreaPagina, podeArea } from '@/lib/comercial/acesso';
import { fichaCliente, montarBriefing } from '@/lib/comercial/clientes';
import { linkTemporario, minioConfigured } from '@/lib/comercial/minio';
import Fone from '../../Fone';

// Ficha individual do cliente/lead. Protegida pela área 'clientes'. Só leitura dos dados;
// atendimento (assumir/responder) fica no setor Atendimento, acessível por botão quando permitido.
export const dynamic = 'force-dynamic';

const brl = (v: number | string | null) => (v == null || v === '' ? '—' : (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }));
const m = (v: string | null) => (v ? `${v} m` : '—');

export default async function FichaPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await exigirAreaPagina('clientes');
  const id = Number((await params).id);
  const f = id ? await fichaCliente(id).catch(() => null) : null;

  if (!f) {
    return (
      <>
        <header className="crm-head"><h1>Ficha do cliente</h1><span className="crm-flex" /><Link className="voltar" href="/comercial/clientes">← voltar</Link></header>
        <p className="crm-vazio">Cliente não encontrado.</p>
      </>
    );
  }

  const b = montarBriefing(f);
  const aberto = f.negocios.find((n) => n.status === 'aberto') ?? f.negocios[0];
  const podeAtender = podeArea(ctx, 'atendimento');
  let midias: { url: string; tipo: string | null; criado_em: string }[] = [];
  if (minioConfigured()) {
    midias = f.midias.map((x) => { try { return { url: linkTemporario(x.objeto), tipo: x.tipo, criado_em: x.criado_em }; } catch { return null; } }).filter(Boolean) as typeof midias;
  }

  return (
    <>
      <header className="crm-head">
        <h1>{f.nome || 'Cliente sem nome'}</h1>
        <span className="crm-flex" />
        {podeAtender && aberto && <Link className="crm-btn" href="/comercial/atendimento">Abrir atendimento</Link>}
        <Link className="voltar" href="/comercial/clientes" style={{ marginLeft: 12 }}>← lista</Link>
      </header>

      {/* BRIEFING AUTOMÁTICO (zero token) */}
      <div className="crm-card" style={{ borderLeft: '3px solid var(--bord)' }}>
        <p className="crm-sec">Briefing automático</p>
        <p style={{ margin: '0 0 10px' }}>{b.texto}</p>
        <div className="crm-grid2">
          <div><span className="crm-muted">Próxima ação recomendada</span><div><b>{b.proximaAcao}</b></div></div>
          <div><span className="crm-muted">Informações pendentes</span><div>{b.pendencias.length ? b.pendencias.map((p, i) => <span key={i} className="crm-optout" style={{ marginRight: 6, display: 'inline-block', marginTop: 4 }}>{p}</span>) : <b>nada pendente</b>}</div></div>
        </div>
      </div>

      <div className="crm-grid2">
        {/* CONTATO */}
        <div className="crm-card">
          <p className="crm-sec">Contato</p>
          <div className="crm-l"><span>Telefone</span><b><Fone whatsapp={f.whatsapp} telefone={f.telefone} /></b></div>
          {f.email && <div className="crm-l"><span>E-mail</span><b>{f.email}</b></div>}
          {f.cargo && <div className="crm-l"><span>Cargo</span><b>{f.cargo}</b></div>}
          <div className="crm-l"><span>Empresa</span><b>{f.empresa || '—'}</b></div>
          <div className="crm-l"><span>Localização</span><b>{[f.cidade, f.estado].filter(Boolean).join(' · ') || '—'}</b></div>
          {f.segmento && <div className="crm-l"><span>Segmento</span><b>{f.segmento}</b></div>}
          <div className="crm-l"><span>Origem do lead</span><b>{f.empresa_origem || '—'}</b></div>
          <div className="crm-l"><span>Primeiro contato</span><b>{f.criado_em}</b></div>
          <div className="crm-l"><span>Último contato</span><b>{f.ultimo_contato || '—'}</b></div>
          {f.nao_contatar && <div className="crm-l"><span>Status</span><b><span className="crm-optout">não contatar (opt-out)</span></b></div>}
        </div>

        {/* NEGOCIAÇÕES + INTERESSES */}
        <div>
          <div className="crm-card">
            <p className="crm-sec">Negociações ({f.negocios.length})</p>
            {f.negocios.length === 0 ? <p className="crm-vazio">Sem negociações vinculadas.</p> : (
              <table className="crm-tab">
                <thead><tr><th>Título</th><th>Etapa / status</th><th>Valor</th><th>Próxima ação</th></tr></thead>
                <tbody>{f.negocios.map((n) => (
                  <tr key={n.id}>
                    <td>{n.titulo}<div className="crm-muted">{n.produto_interesse || ''}</div></td>
                    <td>{n.etapa || '—'}<div className="crm-muted">{n.status}</div></td>
                    <td>{brl(n.valor_estimado)}</td>
                    <td>{n.proxima_acao || <span className="crm-muted">sem próxima ação</span>}{n.proxima_acao_em && <div className="crm-muted">{n.proxima_acao_em}</div>}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
          {f.itens.length > 0 && (
            <div className="crm-card">
              <p className="crm-sec">Equipamentos — interesse comercial</p>
              <table className="crm-tab">
                <thead><tr><th>Papel</th><th>Categoria</th><th>Medida</th><th>Preço</th><th>UF</th><th>Urgência</th></tr></thead>
                <tbody>{f.itens.map((it, i) => (
                  <tr key={i}>
                    <td>{it.papel}</td><td>{it.categoria}</td><td>{m(it.comprimento_m)}</td>
                    <td>{it.papel === 'vendedor' ? brl(it.preco_pedido) : `${brl(it.preco_min)}–${brl(it.preco_max)}`}</td>
                    <td>{it.regiao_uf || '—'}</td><td>{it.urgencia || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* MÍDIA */}
      {f.midias.length > 0 && (
        <div className="crm-card">
          <p className="crm-sec">Fotos, vídeos e documentos ({f.midias.length})</p>
          {midias.length === 0 ? (
            <p className="crm-muted">{f.midias.length} arquivo(s) recebido(s). Visualização indisponível agora (armazenamento de mídia não respondeu).</p>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {midias.map((x, i) => (
                <a key={i} href={x.url} target="_blank" rel="noreferrer" className="crm-btn sec" style={{ fontSize: 12 }}>
                  {x.tipo === 'imagem' ? '🖼' : x.tipo === 'video' ? '🎬' : '📎'} {x.tipo || 'arquivo'} · {x.criado_em}
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* HISTÓRICO */}
      <div className="crm-card">
        <p className="crm-sec">Histórico de atendimento ({f.interacoes.length})</p>
        {f.interacoes.length === 0 ? <p className="crm-vazio">Sem histórico registrado.</p> : (
          <ul className="hist">
            {f.interacoes.map((h, i) => (
              <li key={i}>
                <div className="meta">{h.criado_em} · {h.canal || 'whatsapp'} · {h.direcao || '—'} · {h.por}{h.tem_anexo ? ' · 📎 anexo' : ''}</div>
                <div>{h.resumo || '—'}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
