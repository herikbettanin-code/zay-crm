'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

// Atendimento estilo WhatsApp Web. Rolagens independentes; abre no fim; não força scroll enquanto
// o vendedor lê o histórico; indicador de novas mensagens; mídia por URL estável (proxy) com lightbox.
// Identidade bordô. Permissões checadas no servidor (rotas sob /comercial/atendimento).

interface ConversaResumo {
  negocio_id: number; titulo: string; contato: string | null; whatsapp: string | null;
  empresa: string | null; atendimento_humano: boolean; ultima_msg: string | null;
  ultima_por: string | null; ultima_em: string | null; ultima_tem_anexo: boolean;
  nao_lidas: number; marcada_nao_lida: boolean;
}
type Filtro = 'todas' | 'nao_lidas' | 'ia' | 'vendedor';
const estaNaoLida = (c: ConversaResumo) => c.nao_lidas > 0 || c.marcada_nao_lida;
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
const ehImagem = (t: string | null) => t === 'imagem' || t === 'image' || t === 'foto';
function chaveParaBytes(base64: string): Uint8Array {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64); const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

export default function Chat() {
  const [conversas, setConversas] = useState<ConversaResumo[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [conv, setConv] = useState<ConversaDetalhe | null>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [novas, setNovas] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [gravando, setGravando] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [podePush, setPodePush] = useState(false);

  const msgsRef = useRef<HTMLDivElement | null>(null);
  const camRef = useRef<HTMLInputElement | null>(null);
  const galRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const convIdRef = useRef<number | null>(null);  // conversa atualmente renderizada
  const qtdRef = useRef(0);                        // nº de mensagens já vistas
  const pertoRef = useRef(true);                   // usuário está perto do fim?

  const carregarLista = useCallback(async () => {
    try {
      const r = await fetch('/comercial/atendimento/dados', { cache: 'no-store' });
      const d = await r.json();
      if (d.ok) setConversas(d.conversas);
    } catch { /* silencioso */ }
  }, []);

  const carregarConversa = useCallback(async (id: number) => {
    try {
      const r = await fetch(`/comercial/atendimento/dados?id=${id}`, { cache: 'no-store' });
      const d = await r.json();
      if (d.ok) setConv(d.conversa);
    } catch { /* silencioso */ }
  }, []);

  // Polling: lista a cada 6s; conversa aberta a cada 4s. NÃO força rolagem (ver efeito abaixo).
  useEffect(() => { carregarLista(); const t = setInterval(carregarLista, 6000); return () => clearInterval(t); }, [carregarLista]);
  useEffect(() => {
    if (sel === null) { setConv(null); return; }
    carregarConversa(sel);
    const t = setInterval(() => carregarConversa(sel), 4000);
    return () => clearInterval(t);
  }, [sel, carregarConversa]);

  // Abrir conversa vinda de notificação (?c=) e de cliques na notificação (mensagem do SW).
  useEffect(() => {
    try { const c = new URLSearchParams(window.location.search).get('c'); if (c) setSel(Number(c)); } catch { /* ignore */ }
    setPodePush('Notification' in window && 'serviceWorker' in navigator && !!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && Notification.permission !== 'granted');
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMsg = (ev: MessageEvent) => { const d = ev.data as { tipo?: string; negocioId?: number }; if (d?.tipo === 'abrir-conversa' && d.negocioId) setSel(Number(d.negocioId)); };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);

  const irAoFim = useCallback(() => {
    const el = msgsRef.current; if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  // Rolagem no estilo WhatsApp: abre no fim ao trocar de conversa; em novas mensagens só desce
  // se o vendedor já estava no fim — senão mantém a posição e mostra "novas mensagens".
  useEffect(() => {
    if (!conv) return;
    const qtd = conv.mensagens.length;
    if (convIdRef.current !== conv.negocio.id) {
      convIdRef.current = conv.negocio.id;
      qtdRef.current = qtd;
      pertoRef.current = true;
      setNovas(false);
      requestAnimationFrame(irAoFim);
      return;
    }
    if (qtd > qtdRef.current) {
      if (pertoRef.current) requestAnimationFrame(irAoFim);
      else setNovas(true);
    }
    qtdRef.current = qtd;
  }, [conv, irAoFim]);

  function aoRolar() {
    const el = msgsRef.current; if (!el) return;
    const perto = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    pertoRef.current = perto;
    if (perto && novas) setNovas(false);
  }
  // Imagem que carrega depois: se o vendedor está no fim, mantém colado no fim (não pula pro meio).
  function aoCarregarImg() { if (pertoRef.current) irAoFim(); }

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
    pertoRef.current = true; // ao enviar, acompanha o fim
    const ok = await acao({ acao: 'enviar', negocio_id: sel, texto: texto.trim() });
    setEnviando(false);
    if (ok) { setTexto(''); await carregarConversa(sel); carregarLista(); requestAnimationFrame(irAoFim); }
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
      pertoRef.current = true;
      const ok = await acao({ acao: 'enviar_foto', negocio_id: sel, base64, mime: file.type || 'image/jpeg', texto: texto.trim() });
      if (ok) { setTexto(''); await carregarConversa(sel); carregarLista(); requestAnimationFrame(irAoFim); }
    } finally { setEnviando(false); }
  }

  async function enviarAudioBlob(blob: Blob) {
    if (!sel) return;
    setEnviando(true);
    try {
      const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('leitura')); r.readAsDataURL(blob); });
      const base64 = dataUrl.split(',')[1] ?? '';
      pertoRef.current = true;
      const ok = await acao({ acao: 'enviar_audio', negocio_id: sel, base64, mime: blob.type || 'audio/webm' });
      if (ok) { await carregarConversa(sel); carregarLista(); requestAnimationFrame(irAoFim); }
    } finally { setEnviando(false); }
  }

  async function alternarGravacao() {
    if (gravando) { try { recRef.current?.stop(); } catch { /* ignore */ } return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); const blob = new Blob(chunksRef.current, { type: rec.mimeType }); setGravando(false); if (blob.size) enviarAudioBlob(blob); };
      recRef.current = rec; rec.start(); setGravando(true);
    } catch { setErro('Não consegui acessar o microfone.'); }
  }

  async function ativarNotificacoes() {
    try {
      const chave = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!chave) return;
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveParaBytes(chave) });
      const r = await fetch('/comercial/push/inscrever', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub) });
      if (r.ok) { setPushOn(true); setPodePush(false); }
    } catch { /* silencioso */ }
  }

  function voltarLista() { setSel(null); setConv(null); convIdRef.current = null; }

  return (
    <div className={`at-wrap ${sel !== null ? 'tem-sel' : ''}`}>
      {/* LISTA */}
      <aside className="at-lista">
        <div className="at-cab"><b>Conversas</b>{podePush ? <button className="at-sino" onClick={ativarNotificacoes} title="Ativar notificações">🔔 ativar</button> : pushOn ? <span className="at-sino on">🔔 ativas</span> : null}</div>
        <div className="at-filtros">
          {([['todas', 'Todas'], ['nao_lidas', 'Não lidas'], ['ia', 'IA'], ['vendedor', 'Vendedor']] as [Filtro, string][]).map(([f, rot]) => (
            <button key={f} className={`at-fchip ${filtro === f ? 'on' : ''}`} onClick={() => setFiltro(f)}>{rot}</button>
          ))}
        </div>
        {(() => {
          const lista = conversas.filter((c) => filtro === 'todas' ? true : filtro === 'nao_lidas' ? estaNaoLida(c) : filtro === 'ia' ? !c.atendimento_humano : c.atendimento_humano);
          if (lista.length === 0) return <p className="at-vazio">Nenhuma conversa{filtro !== 'todas' ? ' neste filtro' : ''}.</p>;
          return lista.map((c) => (
            <button key={c.negocio_id} className={`at-item ${sel === c.negocio_id ? 'sel' : ''} ${estaNaoLida(c) ? 'nl' : ''}`} onClick={() => setSel(c.negocio_id)}>
              <div className="at-item-top">
                <span className="at-nome">{c.contato || c.whatsapp || 'Sem nome'}</span>
                <span className="at-dir">
                  {c.nao_lidas > 0 ? <span className="at-badge">{c.nao_lidas}</span> : c.marcada_nao_lida ? <span className="at-badge dot" /> : null}
                  <span className={`at-tag ${c.atendimento_humano ? 'hum' : 'ia'}`}>{c.atendimento_humano ? 'Vendedor' : 'IA'}</span>
                </span>
              </div>
              <div className="at-prev">{c.ultima_tem_anexo ? '📷 ' : ''}{(c.ultima_msg || '').slice(0, 48) || '—'}</div>
              <div className="at-hora">{hora(c.ultima_em)}</div>
            </button>
          ));
        })()}
      </aside>

      {/* THREAD */}
      <section className="at-thread">
        {!conv ? <div className="at-placeholder">Selecione uma conversa</div> : (
          <>
            <header className="at-thead">
              <button className="at-voltar" onClick={voltarLista} title="Voltar à lista">←</button>
              <div className="at-thead-id">
                <b>{conv.contato?.nome || conv.contato?.whatsapp || conv.negocio.titulo}</b>
                <span className="at-sub">{conv.empresa?.nome_fantasia || ''}{conv.contato?.whatsapp ? ` · ${conv.contato.whatsapp}` : ''}</span>
              </div>
              <div className="at-acoes">
                <span className={`at-tag ${conv.atendimento === 'vendedor' ? 'hum' : 'ia'}`}>{conv.atendimento === 'vendedor' ? 'Vendedor' : 'ZAY (IA)'}</span>
                <button className="at-btn" title="Marcar como não lida" onClick={async () => { const id = conv.negocio.id; if (await acao({ acao: 'marcar_nao_lida', negocio_id: id })) { voltarLista(); carregarLista(); } }}>Não lida</button>
                {conv.atendimento === 'vendedor'
                  ? <button className="at-btn devolver" onClick={async () => { if (await acao({ acao: 'devolver', negocio_id: conv.negocio.id })) carregarConversa(conv.negocio.id); }}>Devolver à IA</button>
                  : <button className="at-btn assumir" onClick={async () => { if (await acao({ acao: 'assumir', negocio_id: conv.negocio.id })) carregarConversa(conv.negocio.id); }}>Assumir</button>}
              </div>
            </header>

            <div className="at-msgs" ref={msgsRef} onScroll={aoRolar}>
              {conv.mensagens.map((m) => {
                const temMidia = !!m.anexo_tipo;
                const src = `/comercial/atendimento/midia?m=${m.id}`;
                return (
                  <div key={m.id} className={`at-bolha ${m.por === 'cliente' ? 'esq' : 'dir'} ${m.por} ${temMidia ? 'com-midia' : ''}`}>
                    <div className="at-autor">{quem(m.por)}</div>
                    {temMidia && ehImagem(m.anexo_tipo) ? (
                      <span className="at-midia">
                        <img className="at-foto" src={src} alt="imagem" loading="lazy" decoding="async" onLoad={aoCarregarImg}
                          onClick={() => setLightbox(src)}
                          onError={(e) => { e.currentTarget.style.display = 'none'; const n = e.currentTarget.nextElementSibling as HTMLElement | null; if (n) n.style.display = 'block'; }} />
                        <span className="at-anexo-pend" style={{ display: 'none' }}>📎 mídia indisponível</span>
                      </span>
                    ) : temMidia && m.anexo_tipo === 'video' ? (
                      <video className="at-foto" src={src} controls preload="none" />
                    ) : temMidia && m.anexo_tipo === 'audio' ? (
                      <audio className="at-audio" src={src} controls preload="none" />
                    ) : temMidia ? (
                      <a className="at-anexo" href={src} target="_blank" rel="noreferrer">📎 abrir {m.anexo_tipo}</a>
                    ) : null}
                    {m.resumo ? <div className="at-texto">{m.resumo}</div> : null}
                    <div className="at-ts">{hora(m.criado_em)}</div>
                  </div>
                );
              })}
            </div>

            {novas ? <button className="at-novas" onClick={() => { irAoFim(); setNovas(false); }}>novas mensagens ↓</button> : null}
            {erro ? <div className="at-erro">{erro}</div> : null}
            <footer className="at-composer">
              <input ref={camRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) enviarFoto(f); e.currentTarget.value = ''; }} />
              <input ref={galRef} type="file" accept="image/*,video/*" style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) enviarFoto(f); e.currentTarget.value = ''; }} />
              <button type="button" className="at-foto-btn" title="Câmera" onClick={() => camRef.current?.click()} disabled={enviando}>📷</button>
              <button type="button" className="at-foto-btn" title="Galeria (foto/vídeo)" onClick={() => galRef.current?.click()} disabled={enviando}>🖼️</button>
              <button type="button" className={`at-foto-btn ${gravando ? 'rec' : ''}`} title={gravando ? 'Parar e enviar' : 'Gravar áudio'} onClick={alternarGravacao} disabled={enviando && !gravando}>{gravando ? '⏹' : '🎤'}</button>
              <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') enviar(); }}
                placeholder={gravando ? 'Gravando áudio…' : conv.atendimento === 'vendedor' ? 'Escreva como vendedor…' : 'Enviar assume o atendimento…'} />
              <button onClick={enviar} disabled={enviando || !texto.trim()}>{enviando ? '…' : 'Enviar'}</button>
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

      {lightbox ? <div className="at-lightbox" onClick={() => setLightbox(null)}><img src={lightbox} alt="mídia" /></div> : null}

      <style>{`
        .at-page{height:calc(100vh - 86px)}
        .at-wrap{display:grid;grid-template-columns:300px 1fr 320px;height:100%;gap:1px;background:var(--line);border:1px solid var(--line);border-radius:12px;overflow:hidden;font-size:14px;color:var(--ink)}
        .at-lista,.at-info{background:#fff;overflow-y:auto;min-height:0}
        .at-thread{background:#faf7f8;display:flex;flex-direction:column;min-width:0;min-height:0;position:relative}
        .at-cab{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-bottom:1px solid var(--line);position:sticky;top:0;background:#fff;z-index:1}
        .at-item{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #f1f2f4;background:#fff;padding:10px 14px;cursor:pointer}
        .at-item:hover{background:var(--bord-soft)}.at-item.sel{background:var(--bord-soft)}
        .at-item-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
        .at-nome{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .at-prev{color:var(--steel);font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .at-hora{color:var(--silver);font-size:11px;margin-top:2px}
        .at-tag{font-size:11px;padding:1px 7px;border-radius:999px;white-space:nowrap}
        .at-tag.ia{background:var(--bord-soft);color:var(--bord)}.at-tag.hum{background:#ecfdf5;color:#059669}
        .at-filtros{display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid var(--line);flex-wrap:wrap;position:sticky;top:48px;background:#fff;z-index:1}
        .at-fchip{font-size:12px;border:1px solid var(--line);background:#fff;border-radius:999px;padding:3px 10px;cursor:pointer;color:var(--steel)}
        .at-fchip.on{background:var(--bord);color:#fff;border-color:var(--bord)}
        .at-dir{display:flex;align-items:center;gap:6px}
        .at-badge{background:var(--bord);color:#fff;border-radius:999px;min-width:18px;height:18px;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;padding:0 5px}
        .at-badge.dot{min-width:10px;width:10px;height:10px;padding:0}
        .at-item.nl .at-nome{font-weight:800}
        .at-item.nl .at-prev{color:var(--ink);font-weight:600}
        .at-vazio{color:var(--silver);padding:16px;font-size:13px}
        .at-placeholder{margin:auto;color:var(--silver)}
        .at-thead{display:flex;align-items:center;gap:10px;padding:12px 16px;background:#fff;border-bottom:1px solid var(--line)}
        .at-thead-id{min-width:0;flex:1}.at-thead-id b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .at-sub{color:var(--steel);font-size:12px}
        .at-voltar{border:1px solid var(--line);background:#fff;border-radius:8px;width:32px;height:32px;cursor:pointer;color:var(--bord);font-size:16px;flex:none}
        .at-acoes{display:flex;align-items:center;gap:8px;flex:none}
        .at-btn{border:1px solid var(--line);background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px}
        .at-btn.assumir{background:var(--bord);color:#fff;border-color:var(--bord)}
        .at-btn.devolver{background:#fff;color:var(--ink)}
        .at-msgs{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:8px;min-height:0}
        .at-bolha{max-width:72%;padding:8px 10px;border-radius:12px;box-shadow:0 1px 1px rgba(0,0,0,.05)}
        .at-bolha.com-midia{content-visibility:auto;contain-intrinsic-size:auto 300px}
        .at-bolha.esq{align-self:flex-start;background:#fff;border:1px solid var(--line)}
        .at-bolha.dir{align-self:flex-end;background:#dcf8e7}
        .at-bolha.ia{background:var(--bord-soft)}
        .at-autor{font-size:10px;color:var(--steel);margin-bottom:2px}
        .at-texto{white-space:pre-wrap;line-height:1.35;word-break:break-word}
        .at-midia{display:block}
        .at-foto{max-width:240px;max-height:320px;width:auto;height:auto;object-fit:contain;border-radius:8px;display:block;margin-bottom:4px;cursor:zoom-in;background:#f1f2f4}
        .at-anexo{display:inline-block;color:var(--bord);text-decoration:none;font-size:13px;margin-bottom:4px}
        .at-anexo-pend{color:var(--silver);font-size:12px;font-style:italic}
        .at-ts{font-size:10px;color:var(--silver);text-align:right;margin-top:2px}
        .at-novas{position:absolute;left:50%;transform:translateX(-50%);bottom:74px;background:var(--bord);color:#fff;border:0;border-radius:999px;padding:7px 14px;font-size:12px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.2);z-index:2}
        .at-erro{color:#b91c1c;font-size:12px;padding:0 16px}
        .at-composer{display:flex;gap:6px;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));background:#fff;border-top:1px solid var(--line)}
        .at-composer input[type=text],.at-composer>input:not([type]){flex:1;border:1px solid var(--line);border-radius:999px;padding:9px 14px;font-size:16px;outline:none;min-width:0}
        .at-foto-btn{border:1px solid var(--line);background:#fff;border-radius:999px;width:40px;min-width:40px;cursor:pointer;font-size:16px}
        .at-foto-btn.rec{background:var(--bord);color:#fff;border-color:var(--bord)}
        .at-audio{display:block;max-width:240px;margin-bottom:4px}
        .at-sino{font-size:12px;border:1px solid var(--line);background:#fff;border-radius:999px;padding:3px 9px;cursor:pointer;color:var(--bord)}
        .at-sino.on{color:#059669;border-color:#bfe3c8}
        .at-composer>button:last-child{border:0;background:var(--bord);color:#fff;border-radius:999px;padding:9px 18px;cursor:pointer}
        .at-composer button:disabled{opacity:.5;cursor:default}
        .at-info{padding:16px}
        .at-info h3{font-size:13px;color:var(--ink);margin:4px 0 8px;text-transform:uppercase;letter-spacing:.03em}
        .at-dados{list-style:none;padding:0;margin:0 0 18px}
        .at-dados li{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f2f4}
        .at-dados span{color:var(--steel)}
        .at-opp{border:1px solid var(--line);border-radius:10px;padding:10px;margin-bottom:8px}
        .at-opp.ok{border-color:#a7f3d0;background:#f0fdf4}
        .at-opp-top{display:flex;justify-content:space-between}
        .at-opp-par{font-weight:600;margin:3px 0}
        .at-opp-just{color:var(--steel);font-size:12px}
        .at-opp-falta{color:#b45309;font-size:12px;margin-top:3px}
        .at-opp-acao{font-size:12px;margin-top:4px}
        .at-lightbox{position:fixed;inset:0;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;z-index:1000;cursor:zoom-out;padding:20px}
        .at-lightbox img{max-width:95%;max-height:95%;object-fit:contain;border-radius:6px}
        .at-voltar{display:none}
        @media (max-width:900px){
          .at-page{height:calc(100dvh - 92px)}
          .at-wrap{grid-template-columns:1fr}
          .at-info{display:none}
          .at-voltar{display:block}
          .at-wrap.tem-sel .at-lista{display:none}
          .at-wrap:not(.tem-sel) .at-thread{display:none}
        }
      `}</style>
    </div>
  );
}
