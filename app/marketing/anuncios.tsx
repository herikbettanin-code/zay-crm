'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LinhaAnuncio, LinhaCampanha, LinhaConjunto, Comparacao, Metricas, StatusSimples } from '@/lib/marketing/anuncios';

// Campanha → Conjunto → Anúncio. SÓ LEITURA.
// Atualiza sozinho a cada 5 min (o servidor ainda guarda os números por 3 min, então não pesa na Meta).

export interface FiltroPeriodo { periodo: string; de?: string; ate?: string }

interface Resposta {
  ok: boolean; erro?: string; periodo?: { codigo: string; rotulo: string }; avisoPeriodo?: string | null;
  consultadoEm?: string; numerosEm?: string; incompleto?: boolean; campanhas?: LinhaCampanha[];
  comparacao?: (Comparacao & { conjuntos: number }) | null; inicioTesteAM?: string | null;
  criterioTeste?: { dias: number; gasto: number; conversas: number };
  falhaMeta?: string; desatualizadoDesde?: string;
}

const INTERVALO_MS = 5 * 60_000;

const brl = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const int = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR'));
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
const dataHora = (iso: string | null | undefined) => {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return '—'; }
};

// Anúncio criado hoje (fuso de SP)? Serve para avisar que os números novos só estão na aba "Hoje".
const ehHoje = (iso: string | null) => {
  if (!iso) return false;
  try {
    const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
    return dia(new Date(iso)) === dia(new Date());
  } catch { return false; }
};

const STATUS: Record<StatusSimples, { txt: string; cls: string }> = {
  ativo: { txt: 'Ativo', cls: 'st-ativo' },
  em_analise: { txt: 'Em análise', cls: 'st-analise' },
  com_problema: { txt: 'Com problema', cls: 'st-problema' },
  pausado: { txt: 'Pausado', cls: 'st-pausado' },
};

function Status({ s, motivo, meta }: { s: StatusSimples; motivo?: string | null; meta?: string }) {
  const st = STATUS[s];
  return <span className={`st ${st.cls}`} title={[motivo, meta && `Meta: ${meta}`].filter(Boolean).join(' · ') || undefined}>{st.txt}</span>;
}

function Nums({ m, alcance }: { m: Metricas; alcance?: boolean }) {
  const semConversa = m.gasto > 0 && m.conversas === 0;
  return (
    <>
      <td className="dir">{brl(m.gasto)}</td>
      <td className="dir">{int(m.impressoes)}</td>
      <td className="dir">{alcance ? int(m.alcance) : <span className="muted" title="O alcance não soma entre anúncios: a mesma pessoa pode ter visto mais de um.">—</span>}</td>
      <td className="dir">{int(m.cliques)}</td>
      <td className="dir">{pct(m.ctr)}</td>
      <td className={'dir' + (semConversa ? ' ruim' : '')}>{int(m.conversas)}</td>
      <td className="dir">{m.custoConversa != null ? brl(m.custoConversa) : semConversa ? <span className="ruim">sem conversa</span> : '—'}</td>
    </>
  );
}

function LadoComparacao({ titulo, l, am }: { titulo: string; l: Comparacao['am']; am?: boolean }) {
  return (
    <div className={`cmp-lado${am ? ' am' : ''}`}>
      <div className="cmp-titulo">{titulo} <span className="muted">({l.anuncios} {l.anuncios === 1 ? 'anúncio' : 'anúncios'})</span></div>
      <div className="cmp-barra"><span style={{ width: `${l.fatiaVerba ?? 0}%` }} /></div>
      <div className="cmp-nums">
        <span><b>{l.fatiaVerba != null ? `${l.fatiaVerba.toLocaleString('pt-BR')}%` : '—'}</b> da verba</span>
        <span><b>{brl(l.gasto)}</b> investido</span>
        <span>CTR <b>{pct(l.ctr)}</b></span>
        <span><b>{int(l.conversas)}</b> {l.conversas === 1 ? 'conversa' : 'conversas'}</span>
        <span><b>{brl(l.custoConversa)}</b> por conversa</span>
      </div>
    </div>
  );
}

function BlocoComparacao({ c, compacto }: { c: Comparacao; compacto?: boolean }) {
  return (
    <div className={`cmp${compacto ? ' compacto' : ''}`}>
      <LadoComparacao titulo="Agency Machine" l={c.am} am />
      <LadoComparacao titulo="Anúncios antigos" l={c.antigos} />
    </div>
  );
}

function Maturidade({ inicio, c, criterio }: { inicio: string | null; c: Comparacao; criterio: { dias: number; gasto: number; conversas: number } }) {
  const dias = inicio ? Math.max(0, Math.floor((Date.now() - Date.parse(inicio)) / 86_400_000)) : 0;
  const ok = (l: Comparacao['am']) => l.gasto >= criterio.gasto && l.conversas >= criterio.conversas;
  const maduro = dias >= criterio.dias && ok(c.am) && ok(c.antigos);
  return (
    <p className={`maturidade ${maduro ? 'ok' : ''}`}>
      {maduro
        ? '✅ Teste com dados suficientes para comparar (14 dias, R$ 150 e 20 conversas por lado).'
        : <>⏳ Teste em andamento: dia {dias} de {criterio.dias} · Agency Machine com {brl(c.am.gasto)} de {brl(criterio.gasto)} e {c.am.conversas} de {criterio.conversas} conversas. Ainda não dá para declarar vencedor. A Meta costuma dar menos verba ao anúncio novo nos primeiros dias.</>}
    </p>
  );
}

function Miniatura({ src, alt }: { src: string | null; alt: string }) {
  const [erro, setErro] = useState(false);
  if (!src || erro) return <div className="mini sem">sem<br />imagem</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="mini" src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setErro(true)} />;
}

function LinhaAd({ a }: { a: LinhaAnuncio }) {
  return (
    <tr className={`nv-ad${a.am ? ' eh-am' : ''}`}>
      <td className="nome-ad">
        <div className="ad-info">
          <Miniatura src={a.imagem} alt={a.criativo ?? a.nome} />
          <div>
            <div className="ad-nome">{a.am && <span className="tag-am">AM</span>}{a.nome}</div>
            <div className="ad-meta">
              <Status s={a.status} motivo={a.motivo} meta={a.statusMeta} />
              <span>publicado {dataHora(a.publicadoEm)}</span>
              {a.whatsapp && <span>WhatsApp {a.whatsapp}</span>}
              {a.semEntrega && (ehHoje(a.publicadoEm)
                ? <span className="muted" title="Criado hoje. A Meta mostra os números deste anúncio na aba “Hoje”; o período de vários dias (7/30) consolida em algumas horas.">criado hoje · ver na aba “Hoje”</span>
                : <span className="muted">sem entrega no período</span>)}
            </div>
            {a.motivo && <div className="ad-motivo">{a.motivo}</div>}
          </div>
        </div>
      </td>
      <Nums m={a} alcance />
    </tr>
  );
}

function LinhaConj({ s, aberto, alternar, soAM }: { s: LinhaConjunto; aberto: boolean; alternar: () => void; soAM: boolean }) {
  const ads = soAM ? s.anuncios.filter((a) => a.am) : s.anuncios;
  return (
    <>
      <tr className="nv-conj" onClick={alternar}>
        <td>
          <span className="seta">{aberto ? '▾' : '▸'}</span>
          <span className="conj-nome">{s.nome}</span>
          <Status s={s.status} />
          <span className="muted conj-info">
            {s.anuncios.length} {s.anuncios.length === 1 ? 'anúncio' : 'anúncios'}
            {s.orcamentoDiario != null && <> · {brl(s.orcamentoDiario)}/dia</>}
            {s.whatsapp && <> · WhatsApp {s.whatsapp}</>}
          </span>
        </td>
        <Nums m={s} />
      </tr>
      {aberto && s.comparacao && !soAM && (
        <tr className="nv-cmp"><td colSpan={8}><BlocoComparacao c={s.comparacao} compacto /></td></tr>
      )}
      {aberto && ads.map((a) => <LinhaAd key={a.id} a={a} />)}
    </>
  );
}

export default function ArvoreAnuncios({ filtro }: { filtro: FiltroPeriodo }) {
  const [d, setD] = useState<Resposta | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [soAM, setSoAM] = useState(false);
  const [pausados, setPausados] = useState(false);
  const [busca, setBusca] = useState('');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const iniciou = useRef(false);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ periodo: filtro.periodo });
    if (filtro.periodo === 'custom') { p.set('de', filtro.de ?? ''); p.set('ate', filtro.ate ?? ''); }
    if (pausados) p.set('pausados', '1');
    return p.toString();
  }, [filtro.periodo, filtro.de, filtro.ate, pausados]);

  const buscar = useCallback(async (forcar = false) => {
    setCarregando(true);
    try {
      const r = await fetch(`/api/marketing/anuncios?${qs}${forcar ? '&forcar=1' : ''}`, { cache: 'no-store' });
      const j = (await r.json()) as Resposta;
      if (!j.ok) setErro(j.erro || 'falha');
      else {
        setD(j); setErro('');
        // na primeira carga, abre as campanhas e conjuntos que têm anúncio do Agency Machine
        if (!iniciou.current) {
          iniciou.current = true;
          const ab = new Set<string>();
          for (const c of j.campanhas ?? []) if (c.temAM) { ab.add(c.id); for (const s of c.conjuntos) if (s.anuncios.some((a) => a.am)) ab.add(s.id); }
          setAbertos(ab);
        }
      }
    } catch {
      setErro('sem conexão com o servidor');
    } finally {
      setCarregando(false);
    }
  }, [qs]);

  useEffect(() => { buscar(); }, [buscar]);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') buscar(); }, INTERVALO_MS);
    return () => clearInterval(id);
  }, [buscar]);

  const alternar = (id: string) => setAbertos((ab) => { const n = new Set(ab); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const campanhas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (d?.campanhas ?? [])
      .map((c) => {
        const conjuntos = c.conjuntos.filter((s) => {
          const ads = soAM ? s.anuncios.filter((a) => a.am) : s.anuncios;
          if (!ads.length) return false;
          if (!termo) return true;
          return [c.nome, s.nome, ...ads.map((a) => a.nome)].some((t) => t.toLowerCase().includes(termo));
        });
        return { ...c, conjuntos };
      })
      .filter((c) => c.conjuntos.length > 0);
  }, [d, soAM, busca]);

  const totalAM = useMemo(() => (d?.campanhas ?? []).reduce((n, c) => n + c.conjuntos.reduce((m, s) => m + s.anuncios.filter((a) => a.am).length, 0), 0), [d]);

  return (
    <div className="bloco arvore">
      <div className="arvore-topo">
        <h2>Anúncios por campanha {d?.periodo && <span className="muted">({d.periodo.rotulo})</span>}</h2>
        <div className="status-linha">
          <span className="muted" title="Horário da última atualização bem-sucedida dos indicadores dos anúncios (separado do saldo).">
            {d?.falhaMeta ? `⚠️ Meta não respondeu; indicadores de ${dataHora(d.desatualizadoDesde)}` : `Indicadores atualizados em ${dataHora(d?.numerosEm)}`}
          </span>
          <button className="btn-atualizar" onClick={() => buscar(true)} disabled={carregando}>{carregando ? '…' : '↻ atualizar'}</button>
        </div>
      </div>

      <div className="filtros-arvore">
        <div className="tabs pequenas">
          <a className={!soAM ? 'on' : ''} onClick={() => setSoAM(false)}>Todos</a>
          <a className={soAM ? 'on' : ''} onClick={() => setSoAM(true)}>Só Agency Machine ({totalAM})</a>
        </div>
        <label className="chk"><input type="checkbox" checked={pausados} onChange={(e) => setPausados(e.target.checked)} /> mostrar pausados sem entrega</label>
        <input className="busca" placeholder="buscar campanha, conjunto ou anúncio" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>

      {d?.avisoPeriodo && <p className="aviso-stale">Período personalizado inválido ({d.avisoPeriodo}); mostrando 7 dias.</p>}
      {d?.incompleto && <p className="aviso-stale">A conta tem muitos anúncios; a lista pode estar incompleta.</p>}
      {erro && !d && <p className="erro">Não consegui ler os anúncios: {erro}</p>}

      {d?.comparacao && d.criterioTeste && (
        <div className="cmp-geral">
          <h3>Agency Machine x anúncios antigos <span className="muted">(nos {d.comparacao.conjuntos} conjuntos onde rodam lado a lado)</span></h3>
          <BlocoComparacao c={d.comparacao} />
          <Maturidade inicio={d.inicioTesteAM ?? null} c={d.comparacao} criterio={d.criterioTeste} />
        </div>
      )}

      {!d && !erro && <p className="vazio">Carregando…</p>}
      {d && campanhas.length === 0 && <p className="vazio">Nenhum anúncio para mostrar com esses filtros.</p>}

      {campanhas.length > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela-arvore">
            <thead>
              <tr>
                <th>Campanha · conjunto · anúncio</th>
                <th className="dir">Investido</th><th className="dir">Impressões</th><th className="dir">Alcance</th>
                <th className="dir">Cliques</th><th className="dir">CTR</th><th className="dir">Conversas</th><th className="dir">Custo/conversa</th>
              </tr>
            </thead>
            <tbody>
              {campanhas.map((c) => (
                <Fragment key={c.id}>
                  <tr className="nv-camp" onClick={() => alternar(c.id)}>
                    <td>
                      <span className="seta">{abertos.has(c.id) ? '▾' : '▸'}</span>
                      <b>{c.nome}</b> {c.temAM && <span className="tag-am">AM</span>} <Status s={c.status} />
                    </td>
                    <Nums m={c} />
                  </tr>
                  {abertos.has(c.id) && c.conjuntos.map((s) => (
                    <LinhaConj key={s.id} s={s} aberto={abertos.has(s.id)} alternar={() => alternar(s.id)} soAM={soAM} />
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted nota">
        Clique na campanha e no conjunto para abrir. <span className="tag-am">AM</span> = criado pelo Agency Machine (nome começa com [AM]).
        Anúncio novo aparece mesmo sem gasto. CTR = cliques ÷ impressões. Atualiza sozinho a cada 5 min; os números da Meta podem levar alguns minutos para mudar.
      </p>
    </div>
  );
}
