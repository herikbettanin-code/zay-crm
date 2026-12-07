'use client';
import { useState } from 'react';
import Link from 'next/link';

// Funil comercial em Kanban (Fase 2). Arrastar cartões entre etapas (desktop) ou usar o seletor
// "mover" (funciona no celular também). Atualiza no banco e destaca negócios sem próxima ação.

interface Card {
  id: number; titulo: string; contato_id: number | null; contato: string | null; whatsapp: string | null;
  empresa: string | null; cidade: string | null; valor: number | null;
  proxima_acao: string | null; proxima_acao_em: string | null; sem_acao: boolean; origem: string | null;
}
interface Etapa { id: number; nome: string; ordem: number; cards: Card[]; soma: number }

const brl = (v: number | null) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }));
const soma = (cards: Card[]) => cards.reduce((s, c) => s + (c.valor ?? 0), 0);

export default function Kanban({ etapas }: { etapas: Etapa[] }) {
  const [colunas, setColunas] = useState<Etapa[]>(etapas);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [erro, setErro] = useState('');

  async function mover(negocioId: number, destinoId: number) {
    const origem = colunas.find((col) => col.cards.some((c) => c.id === negocioId));
    if (!origem || origem.id === destinoId) return;
    const card = origem.cards.find((c) => c.id === negocioId)!;
    const anterior = colunas;
    // otimista
    setColunas((cols) => cols.map((col) => {
      if (col.id === origem.id) { const cards = col.cards.filter((c) => c.id !== negocioId); return { ...col, cards, soma: soma(cards) }; }
      if (col.id === destinoId) { const cards = [card, ...col.cards]; return { ...col, cards, soma: soma(cards) }; }
      return col;
    }));
    try {
      const r = await fetch('/comercial/funil/mover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ negocioId, etapaId: destinoId }) });
      if (!r.ok) throw new Error();
    } catch { setColunas(anterior); setErro('Não consegui mover agora. Tente de novo.'); setTimeout(() => setErro(''), 3000); }
  }

  const total = colunas.reduce((s, c) => s + c.cards.length, 0);

  return (
    <>
      <header className="crm-head"><h1>Funil comercial</h1><span className="crm-flex" /><span className="crm-muted">{total} negócios abertos</span></header>
      {erro ? <div className="crm-card" style={{ color: '#b42318' }}>{erro}</div> : null}
      <div className="kb-board">
        {colunas.map((et) => (
          <div key={et.id} className={`kb-col ${et.nome === 'Ganho' ? 'ok' : et.nome === 'Perdido' ? 'perd' : ''}`}
            onDragOver={(e) => { e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); const id = Number(e.dataTransfer.getData('text/plain')); if (id) mover(id, et.id); setArrastando(null); }}>
            <div className="kb-cab"><span>{et.nome}</span><b>{et.cards.length}</b></div>
            {et.soma > 0 ? <div className="kb-soma">{brl(et.soma)}</div> : null}
            <div className="kb-cards">
              {et.cards.length === 0 ? <div className="kb-vazio">—</div> : et.cards.map((c) => (
                <div key={c.id} className={`kb-card ${arrastando === c.id ? 'drag' : ''}`} draggable
                  onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(c.id)); e.dataTransfer.effectAllowed = 'move'; setArrastando(c.id); }}
                  onDragEnd={() => setArrastando(null)}>
                  <div className="kb-nome">
                    {c.contato_id ? <Link href={`/comercial/clientes/${c.contato_id}`} className="kb-link">{c.contato || c.titulo}</Link> : (c.contato || c.titulo)}
                  </div>
                  {(c.empresa || c.cidade) ? <div className="kb-emp">{c.empresa || ''}{c.cidade ? ` · ${c.cidade}` : ''}</div> : null}
                  <div className="kb-linha">
                    <span className="kb-val">{brl(c.valor)}</span>
                    {c.origem ? <span className="kb-orig">{c.origem}</span> : null}
                  </div>
                  <div className={`kb-acao ${c.sem_acao ? 'falta' : ''}`}>
                    {c.sem_acao ? 'sem próxima ação' : c.proxima_acao}{!c.sem_acao && c.proxima_acao_em ? ` · ${c.proxima_acao_em}` : ''}
                  </div>
                  <select className="kb-mover" value={et.id} onChange={(e) => mover(c.id, Number(e.target.value))} aria-label="Mover para etapa">
                    {colunas.map((o) => <option key={o.id} value={o.id}>{o.id === et.id ? `● ${o.nome}` : `mover → ${o.nome}`}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <style>{`
        .kb-board{display:flex;gap:12px;overflow-x:auto;padding-bottom:14px;align-items:flex-start}
        .kb-col{flex:0 0 250px;background:#eef0f2;border-radius:12px;padding:10px;min-height:120px}
        .kb-col.ok{background:#eefaf1}.kb-col.perd{background:#f7eeef}
        .kb-cab{display:flex;justify-content:space-between;align-items:center;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--steel);margin:2px 4px 6px}
        .kb-cab b{color:var(--bord);background:#fff;border-radius:999px;padding:0 8px}
        .kb-col.ok .kb-cab b{color:#1b7a3d}.kb-col.perd .kb-cab b{color:#b42318}
        .kb-soma{font-size:11px;color:var(--steel);margin:0 4px 8px;font-variant-numeric:tabular-nums}
        .kb-cards{display:flex;flex-direction:column;gap:8px}
        .kb-vazio{color:var(--silver);text-align:center;padding:8px;font-size:13px}
        .kb-card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px;box-shadow:0 1px 1px rgba(0,0,0,.04);cursor:grab}
        .kb-card.drag{opacity:.5}
        .kb-nome{font-weight:600}
        .kb-link{color:var(--bord);text-decoration:none}
        .kb-emp{color:var(--steel);font-size:12px;margin-top:1px}
        .kb-linha{display:flex;justify-content:space-between;align-items:center;margin-top:7px;gap:8px}
        .kb-val{font-weight:700;font-variant-numeric:tabular-nums}
        .kb-orig{font-size:10px;color:var(--silver);text-transform:uppercase;letter-spacing:.03em;text-align:right}
        .kb-acao{font-size:12px;color:var(--steel);margin-top:7px;border-top:1px dashed var(--line);padding-top:6px}
        .kb-acao.falta{color:#b42318;font-weight:600}
        .kb-mover{margin-top:8px;width:100%;border:1px solid var(--line);border-radius:8px;padding:5px 8px;font-size:12px;background:#fff;color:var(--ink)}
        @media(max-width:820px){ .kb-col{flex-basis:80vw} }
      `}</style>
    </>
  );
}
