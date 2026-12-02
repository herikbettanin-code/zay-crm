'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

// Interface de atendimento estilo WhatsApp Web. Tudo via fetch às rotas sob /comercial/atendimento.
// Identifica quem atende (IA x vendedor), assume/devolve, envia texto e mostra fotos.
// Multi-vendedor no futuro: a lista já aceita filtro por vendedor no backend.

interface ConversaResumo {
  negocio_id: number; titulo: string; contato: string | null; whatsapp: string | null;
  empresa: string | null; atendimento_humano: boolean; ultima_msg: string | null;
  ultima_por: string | null; ultima_em: string | null; ultima_tem_anexo: boolean;
}
interface Mensagem { id: number; por: string; direcao: string | null; resumo: string | null; criado_em: string; anexo_url: string | null; anexo_tipo: string | null }
interface Demanda { papel?: string; categoria?: string; comprimento_m?: string; estado?: string; preco_min?: number; preco_max?: number; preco_pedido?: number; regiao_uf?: string; regiao_cidade?: string; urgencia?: string; status?: string; verificado?: boolean }
interface Oportunidade { situacao: string; score: number; comprador: string | null; vendedor: string | null; justificativa: string | null; faltando: string | null; proxima_acao: string | null }
interface ConversaDetalhe {
  negocio: { id: number; titulo: string; status: string; atendimento_humano: boolean; cidade: string | null; urgencia: string | null };
  contato: { nome: string | null; whatsapp: string | null; cargo: string | null } | null;
  empresa: { nome_fantasia: string | null; cidade: string | null; estado: string | null } | null;
  atendimento: string; mensagens: Mensagem[]; demanda: Demanda | null; oportunidades: Oportunidade[];
}

const brl = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const hora = (s: string | null) => { if (!s) return ''; try { return new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const quem = (por: string) => (por === 'cliente' ? 'Cliente' : por === 'humano' ? 'Vendedor' : 'ZAY (IA)');

export default function Chat() {
  const [conversas, setConversas] = useState<ConversaResumo[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [conv, setConv] = useState<ConversaDetalhe | null>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const fimRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const carregarLista = useCallback(async () => {
    try {
      const r = await fetch('/comercial/atendimento/dados', { cache: 'no-store' });
      const d = await r.json();
      if (d.ok) setConversas(d.conversas);
    } catch { /* silencioso: tenta no próximo ciclo */ }
  }, []);

  const carregarConversa = useCallback(async (id: number) => {
    try {
      const r = await fetch(`/comercial/atendimento/dados?id=${id}`, { cache: 'no-store' });
      const d = await r.json();
      if (d.ok) setConv(d.conversa);
    } catch { /* silencioso */ }
  }, []);

  // Polling: lista a cada 6s; conversa aberta a cada 4s.
  useEffect(() => { carregarLista(); const t = setInterval(carregarLista, 6000); return () => clearInterval(t); }, [carregarLista]);
  useEffect(() => {
    if (sel === null) return;
    carregarConversa(sel);
    const t = setInterval(() => carregarConversa(sel), 4000);
    return () => clearInterval(t);
  }, [sel, carregarConversa]);
  useEffect(() => { fimRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [conv?.mensagens.length]);

  async function acao(payload: Record<string, unknown>) {
    setErro('');
    const r = await fetch('/comercial/atendimento/acao', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    const d = await r.json().catch(() => ({ ok: false, erro: 'falha' }));
    if (!d.ok) setErro(d.erro || 'falha na ação');
    return d.ok as boolean;
  }

  async function enviar() {
    if (!sel || !texto.trim() || enviando) return;
    setEnviando(true);
    const ok = await acao({ acao: 'enviar', negocio_id: sel, texto: texto.trim() });
    setEnviando(false);
    if (ok) { setTexto(''); carregarConversa(sel); carregarLista(); }
  }

  async function enviarFoto(file: File) {
    if (!sel || enviando) return;
    setEnviando(true);
    try {
      const dataUrl = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result));
        r.onerror = () => rej(new Error('leitura'));
        r.readAsDataURL(file);
      });
      const base64 = dataUrl.split(',')[1] ?? '';
      const ok = await acao({ acao: 'enviar_foto', negocio_id: sel, base64, mime: file.type || 'image/jpeg', texto: texto.trim() });
      if (ok) { setTexto(''); carregarConversa(sel); carregarLista(); }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="at-wrap">
      {/* LISTA */}
      <aside className="at-lista">
        <div className="at-cab"><b>Conversas</b><a href="/comercial" className="at-link">painel</a></div>
        {conversas.length === 0 ? <p className="at-vazio">Nenhuma conversa ainda.</p> : conversas.map((c) => (
          <button key={c.negocio_id} className={`at-item ${sel === c.negocio_id ? 'sel' : ''}`} onClick={() => setSel(c.negocio_id)}>
            <div className="at-item-top">
              <span className="at-nome">{c.contato || c.whatsapp || 'Sem nome'}</span>
              <span className={`at-tag ${c.atendimento_humano ? 'hum' : 'ia'}`}>{c.atendimento_humano ? 'Vendedor' : 'IA'}</span>
            </div>
            <div className="at-prev">{c.ultima_tem_anexo ? '📷 ' : ''}{(c.ultima_msg || '').slice(0, 48) || '—'}</div>
            <div className="at-hora">{hora(c.ultima_em)}</div>
          </button>
        ))}
      </aside>

      {/* THREAD */}
      <section className="at-thread">
        {!conv ? <div className="at-placeholder">Selecione uma conversa</div> : (
          <>
            <header className="at-thead">
              <div>
                <b>{conv.contato?.nome || conv.contato?.whatsapp || conv.negocio.titulo}</b>
                <span className="at-sub">{conv.empresa?.nome_fantasia || ''} {conv.contato?.whatsapp ? `· ${conv.contato.whatsapp}` : ''}</span>
              </div>
              <div className="at-acoes">
                <span className={`at-tag ${conv.atendimento === 'vendedor' ? 'hum' : 'ia'}`}>Atendendo: {conv.atendimento === 'vendedor' ? 'Vendedor' : 'ZAY (IA)'}</span>
                {conv.atendimento === 'vendedor'
                  ? <button className="at-btn devolver" onClick={async () => { if (await acao({ acao: 'devolver', negocio_id: conv.negocio.id })) carregarConversa(conv.negocio.id); }}>Devolver à IA</button>
                  : <button className="at-btn assumir" onClick={async () => { if (await acao({ acao: 'assumir', negocio_id: conv.negocio.id })) carregarConversa(conv.negocio.id); }}>Assumir</button>}
              </div>
            </header>

            <div className="at-msgs">
              {conv.mensagens.map((m) => (
                <div key={m.id} className={`at-bolha ${m.por === 'cliente' ? 'esq' : 'dir'} ${m.por}`}>
                  <div className="at-autor">{quem(m.por)}</div>
                  {m.anexo_url ? <a href={m.anexo_url} target="_blank" rel="noreferrer"><img className="at-foto" src={m.anexo_url} alt="foto" /></a>
                    : m.anexo_tipo ? <div className="at-anexo-pend">📎 {m.anexo_tipo} (não baixado)</div> : null}
                  {m.resumo ? <div className="at-texto">{m.resumo}</div> : null}
                  <div className="at-ts">{hora(m.criado_em)}</div>
                </div>
              ))}
              <div ref={fimRef} />
            </div>

            {erro ? <div className="at-erro">{erro}</div> : null}
            <footer className="at-composer">
              <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) enviarFoto(f); e.currentTarget.value = ''; }} />
              <button type="button" className="at-foto-btn" title="Enviar foto" onClick={() => fileRef.current?.click()} disabled={enviando}>📷</button>
              <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') enviar(); }}
                placeholder={conv.atendimento === 'vendedor' ? 'Escreva como vendedor…' : 'Enviar assume o atendimento…'} />
              <button onClick={enviar} disabled={enviando || !texto.trim()}>{enviando ? '...' : 'Enviar'}</button>
            </footer>
          </>
        )}
      </section>

      {/* PAINEL LATERAL: dados comerciais + oportunidades */}
      <aside className="at-info">
        {!conv ? null : (
          <>
            <h3>Informações comerciais</h3>
            {conv.demanda ? (
              <ul className="at-dados">
                <li><span>Interesse</span><b>{conv.demanda.papel === 'vendedor' ? 'Quer vender' : conv.demanda.papel === 'comprador' ? 'Quer comprar' : '—'}</b></li>
                <li><span>Categoria</span><b>{conv.demanda.categoria || '—'}</b></li>
                <li><span>Comprimento</span><b>{conv.demanda.comprimento_m ? `${conv.demanda.comprimento_m} m` : '—'}</b></li>
                <li><span>Preço</span><b>{conv.demanda.papel === 'vendedor' ? brl(conv.demanda.preco_pedido) : `${brl(conv.demanda.preco_min)} – ${brl(conv.demanda.preco_max)}`}</b></li>
                <li><span>Região</span><b>{conv.demanda.regiao_cidade ? `${conv.demanda.regiao_cidade}/` : ''}{conv.demanda.regiao_uf || '—'}</b></li>
                <li><span>Urgência</span><b>{conv.demanda.urgencia || '—'}</b></li>
                <li><span>Situação</span><b>{conv.demanda.status || '—'}{conv.demanda.verificado ? '' : ' (a confirmar)'}</b></li>
              </ul>
            ) : <p className="at-vazio">Ainda sem dados extraídos.</p>}

            <h3>Oportunidades compatíveis</h3>
            {conv.oportunidades.length === 0 ? <p className="at-vazio">Nenhuma ainda.</p> : conv.oportunidades.map((o, i) => (
              <div key={i} className={`at-opp ${o.situacao === 'qualificada' ? 'ok' : ''}`}>
                <div className="at-opp-top"><b>{o.situacao === 'qualificada' ? 'Qualificada' : 'A confirmar'}</b><span>score {o.score}</span></div>
                <div className="at-opp-par">{o.comprador || '—'} × {o.vendedor || '—'}</div>
                <div className="at-opp-just">{o.justificativa}</div>
                {o.faltando ? <div className="at-opp-falta">falta: {o.faltando}</div> : null}
                <div className="at-opp-acao">{o.proxima_acao}</div>
              </div>
            ))}
          </>
        )}
      </aside>

      <style>{`
        .at-wrap{display:grid;grid-template-columns:300px 1fr 320px;height:calc(100vh - 16px);gap:1px;background:#e6e8eb;border:1px solid #e6e8eb;border-radius:12px;overflow:hidden;font-size:14px;color:#1f2328}
        .at-lista,.at-info{background:#fff;overflow-y:auto}
        .at-thread{background:#f7f8fa;display:flex;flex-direction:column;min-width:0}
        .at-cab{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-bottom:1px solid #eef0f2;position:sticky;top:0;background:#fff}
        .at-link{color:#6b7280;text-decoration:none;font-size:12px}
        .at-item{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #f1f2f4;background:#fff;padding:10px 14px;cursor:pointer}
        .at-item:hover{background:#f7f8fa}.at-item.sel{background:#eef2ff}
        .at-item-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
        .at-nome{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .at-prev{color:#6b7280;font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .at-hora{color:#9aa1a9;font-size:11px;margin-top:2px}
        .at-tag{font-size:11px;padding:1px 7px;border-radius:999px;white-space:nowrap}
        .at-tag.ia{background:#eef2ff;color:#4f46e5}.at-tag.hum{background:#ecfdf5;color:#059669}
        .at-vazio{color:#9aa1a9;padding:16px;font-size:13px}
        .at-placeholder{margin:auto;color:#9aa1a9}
        .at-thead{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#fff;border-bottom:1px solid #eef0f2}
        .at-sub{color:#6b7280;font-size:12px;margin-left:8px}
        .at-acoes{display:flex;align-items:center;gap:8px}
        .at-btn{border:1px solid #d7dbe0;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px}
        .at-btn.assumir{background:#4f46e5;color:#fff;border-color:#4f46e5}
        .at-btn.devolver{background:#fff;color:#374151}
        .at-msgs{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:8px}
        .at-bolha{max-width:72%;padding:8px 10px;border-radius:12px;box-shadow:0 1px 1px rgba(0,0,0,.05)}
        .at-bolha.esq{align-self:flex-start;background:#fff;border:1px solid #eef0f2}
        .at-bolha.dir{align-self:flex-end;background:#dcf8e7}
        .at-bolha.ia{background:#eef2ff}
        .at-autor{font-size:10px;color:#6b7280;margin-bottom:2px}
        .at-texto{white-space:pre-wrap;line-height:1.35}
        .at-foto{max-width:230px;border-radius:8px;display:block;margin-bottom:4px}
        .at-anexo-pend{color:#9aa1a9;font-size:12px;font-style:italic}
        .at-ts{font-size:10px;color:#9aa1a9;text-align:right;margin-top:2px}
        .at-erro{color:#b91c1c;font-size:12px;padding:0 16px}
        .at-composer{display:flex;gap:8px;padding:12px 16px;background:#fff;border-top:1px solid #eef0f2}
        .at-composer input{flex:1;border:1px solid #d7dbe0;border-radius:999px;padding:9px 14px;font-size:14px;outline:none}
        .at-composer button{border:0;background:#4f46e5;color:#fff;border-radius:999px;padding:9px 18px;cursor:pointer}
        .at-composer button:disabled{opacity:.5;cursor:default}
        .at-info{padding:16px}
        .at-info h3{font-size:13px;color:#374151;margin:4px 0 8px;text-transform:uppercase;letter-spacing:.03em}
        .at-dados{list-style:none;padding:0;margin:0 0 18px}
        .at-dados li{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f2f4}
        .at-dados span{color:#6b7280}
        .at-opp{border:1px solid #eef0f2;border-radius:10px;padding:10px;margin-bottom:8px}
        .at-opp.ok{border-color:#a7f3d0;background:#f0fdf4}
        .at-opp-top{display:flex;justify-content:space-between}
        .at-opp-par{font-weight:600;margin:3px 0}
        .at-opp-just{color:#6b7280;font-size:12px}
        .at-opp-falta{color:#b45309;font-size:12px;margin-top:3px}
        .at-opp-acao{font-size:12px;margin-top:4px}
        @media (max-width:900px){.at-wrap{grid-template-columns:1fr}.at-lista,.at-info{display:none}}
      `}</style>
    </div>
  );
}
