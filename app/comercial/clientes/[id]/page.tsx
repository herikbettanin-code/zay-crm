import { redirect } from 'next/navigation';
import Link from 'next/link';
import { autenticado } from '@/lib/comercial/auth';
import { fichaCliente } from '@/lib/comercial/clientes';
import Shell from '../../_shell';
import Fone from '../../Fone';

// Ficha individual do cliente/lead (Fase 1). Só leitura: dados, telefone, negociações, histórico, interesses.
export const dynamic = 'force-dynamic';

const brl = (v: number | string | null) => (v == null || v === '' ? '—' : (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }));
const m = (v: string | null) => (v ? `${v} m` : '—');

export default async function FichaPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await autenticado())) redirect('/comercial/entrar');
  const id = Number((await params).id);
  const f = id ? await fichaCliente(id).catch(() => null) : null;

  if (!f) {
    return (
      <Shell ativo="clientes" titulo="Ficha do cliente" acao={<Link className="voltar" href="/comercial/clientes">← voltar</Link>}>
        <p className="crm-vazio">Cliente não encontrado.</p>
      </Shell>
    );
  }

  return (
    <Shell ativo="clientes" titulo={f.nome || 'Cliente sem nome'} acao={<Link className="voltar" href="/comercial/clientes">← voltar para a lista</Link>}>
      <div className="crm-grid2">
        {/* DADOS + CONTATO */}
        <div className="crm-card">
          <p className="crm-sec">Contato</p>
          <div className="crm-l"><span>Telefone</span><b><Fone whatsapp={f.whatsapp} telefone={f.telefone} /></b></div>
          {f.email && <div className="crm-l"><span>E-mail</span><b>{f.email}</b></div>}
          {f.cargo && <div className="crm-l"><span>Cargo</span><b>{f.cargo}</b></div>}
          <div className="crm-l"><span>Empresa</span><b>{f.empresa || '—'}</b></div>
          <div className="crm-l"><span>Cidade/UF</span><b>{[f.cidade, f.estado].filter(Boolean).join(' · ') || '—'}</b></div>
          {f.segmento && <div className="crm-l"><span>Segmento</span><b>{f.segmento}</b></div>}
          <div className="crm-l"><span>Origem</span><b>{f.empresa_origem || '—'}</b></div>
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
                <thead><tr><th>Título</th><th>Etapa</th><th>Valor</th><th>Próxima ação</th></tr></thead>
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
              <p className="crm-sec">Equipamentos (interesse)</p>
              <table className="crm-tab">
                <thead><tr><th>Papel</th><th>Categoria</th><th>Medida</th><th>Preço</th><th>UF</th></tr></thead>
                <tbody>{f.itens.map((it, i) => (
                  <tr key={i}>
                    <td>{it.papel}</td><td>{it.categoria}</td><td>{m(it.comprimento_m)}</td>
                    <td>{it.papel === 'vendedor' ? brl(it.preco_pedido) : `${brl(it.preco_min)}–${brl(it.preco_max)}`}</td>
                    <td>{it.regiao_uf || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* HISTÓRICO */}
      <div className="crm-card">
        <p className="crm-sec">Histórico de interações ({f.interacoes.length})</p>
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
    </Shell>
  );
}
