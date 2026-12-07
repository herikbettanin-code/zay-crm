'use client';
import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { DadosPainel } from '@/lib/financeiro/painel';

const brl = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const reg = (v: number) => (v > 0 ? brl(v) : 'Sem registros');
const brlK = (v: number) => (v >= 1000 ? `R$ ${Math.round(v / 1000)}k` : `R$ ${Math.round(v)}`);
const pad2 = (x: number) => String(x).padStart(2, '0');
const MESES = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

type View = 'geral' | 'empresas' | 'movimentacoes' | 'calendario' | 'metas' | 'plano' | 'chat';
interface Msg { de: 'herik' | 'ingrid'; texto: string }

const CLS: Record<string, string> = {
  confirmada: 'confirmado', informada: 'informado', estimada: 'estimado',
  projetada: 'projetado', a_receber: 'previsto', meta: 'meta',
};
const clsTag = (c: string) => CLS[c] ?? 'informado';
const dirCor = (d: string) => (d === 'receita' ? 'rc-good' : d === 'despesa' ? 'rc-crit' : 'rc-mut');

export default function PainelCliente({ dados }: { dados: DadosPainel }) {
  const router = useRouter();
  const [saindo, setSaindo] = useState(false);
  const [view, setView] = useState<View>('geral');
  const [empresa, setEmpresa] = useState<string | null>(null);

  async function sair() {
    setSaindo(true);
    try { await fetch('/api/ingrid/auth', { method: 'DELETE' }); } catch { /* ignore */ }
    router.push('/ingrid/login'); router.refresh();
  }
  function irPara(v: View) { setEmpresa(null); setView(v); }

  const maxTraj = Math.max(260000, ...dados.trajetoria2027.map((p) => Math.max(p.meta, p.realizado)));
  const maxDesp = Math.max(1, ...dados.despesasCategoria.map((d) => d.valor));

  const NAV: { v: View; label: string; breve?: boolean }[] = [
    { v: 'geral', label: 'Visão geral' },
    { v: 'empresas', label: 'Empresas' },
    { v: 'movimentacoes', label: 'Movimentações' },
    { v: 'calendario', label: 'Calendário' },
    { v: 'metas', label: 'Metas' },
    { v: 'plano', label: 'Plano de ação' },
    { v: 'chat', label: 'Chat Ingrid' },
  ];

  return (
    <div className="ig">
      <style>{CSS}</style>

      <header className="top">
        <div className="brand"><span className="logo">INGRID</span><span className="bsub">Diretoria Financeira & Estratégica</span></div>
        <span className="flex1" />
        <span className="pill lock">🔒 Confidencial</span>
        <button className="sair" onClick={sair} disabled={saindo}>{saindo ? '…' : 'Sair'}</button>
      </header>

      <div className="body">
        <nav className="side">
          {NAV.map((n) => (
            <button key={n.v} className={`nav ${view === n.v ? 'ativo' : ''}`} onClick={() => irPara(n.v)}>{n.label}</button>
          ))}
        </nav>

        <main className="main">
          {view === 'geral' && <Geral dados={dados} maxTraj={maxTraj} maxDesp={maxDesp} />}
          {view === 'empresas' && <Empresas dados={dados} empresa={empresa} setEmpresa={setEmpresa} />}
          {view === 'movimentacoes' && <Movimentacoes dados={dados} />}
          {view === 'calendario' && <Calendario dados={dados} />}
          {view === 'metas' && <Metas dados={dados} />}
          {view === 'plano' && <PlanoAcao dados={dados} />}
          {view === 'chat' && <Chat />}
          <footer className="ft">Ingrid · departamento interno da ZAY · dados ao vivo do banco · {dados.mes}/{dados.ano}</footer>
        </main>
      </div>
    </div>
  );
}

/* ---------- VISÃO GERAL ---------- */
function Geral({ dados, maxTraj, maxDesp }: { dados: DadosPainel; maxTraj: number; maxDesp: number }) {
  return (
    <>
      <section>
        <div className="sh"><h2>Visão geral</h2><span className="ln" /></div>
        <div className="grid kpi">
          <Tile k="Disponibilidade" v={brl(dados.disponibilidade)} meta="caixa informado" cls="informado" />
          <Tile k="Receita confirmada (mês)" v={reg(dados.receitaMes)} meta={`de ${dados.mes}/${dados.ano}`} cls="confirmado" />
          <Tile k="A receber" v={brl(dados.aReceber.reduce((s, a) => s + a.valor, 0))} meta="não é caixa" cls="previsto" />
          <Tile k="Despesa recorrente" v={brl(dados.despesaProjetada)} meta="/mês" cls="projetado" />
          <Tile k="Dívidas ativas" v={brl(dados.dividas.reduce((s, d) => s + (d.principal ?? 0), 0))} meta="atenção" cls="crit" />
          <Tile k="Meta do mês" v={dados.metaMes != null ? brl(dados.metaMes) : '—'} meta={dados.metaMes != null ? `faltam ${brl(dados.falta)}` : 'metas começam jan/2027'} cls="meta" />
        </div>
        <Legenda />
      </section>

      <section>
        <div className="sh"><h2>Crescimento 2027 — meta × realizado</h2><span className="ln" /></div>
        <div className="card">
          <div className="chartwrap">
            <div className="yaxis">
              <span>{brlK(maxTraj)}</span><span>{brlK(maxTraj * 0.75)}</span><span>{brlK(maxTraj * 0.5)}</span><span>{brlK(maxTraj * 0.25)}</span><span>R$ 0</span>
            </div>
            <div className="chart">
              {dados.trajetoria2027.map((p, i) => (
                <div className="col" key={i} title={`${MESES[i]}: meta ${brl(p.meta)} · realizado ${brl(p.realizado)}`}>
                  <div className="bars">
                    <span className="bar meta" style={{ height: `${(p.meta / maxTraj) * 100}%` }} />
                    <span className="bar real" style={{ height: `${(p.realizado / maxTraj) * 100}%` }} />
                  </div>
                  <span className="mo">{MESES[i]}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="legs">
            <span><i className="sw meta" /> meta</span>
            <span><i className="sw real" /> realizado</span>
            <span className="muted">acumulado meta 2027: {brl(dados.trajetoria2027.reduce((s, p) => s + p.meta, 0))}</span>
          </div>
        </div>
      </section>

      <section>
        <div className="sh"><h2>Cenários de despesa pessoal</h2><span className="ln" /></div>
        <div className="grid kpi">
          <Tile k="Atual" v={brl(dados.despesaAtual)} meta="com dívidas" cls="projetado" />
          <Tile k="Após quitar dívidas" v={brl(dados.despesaAposQuitacao)} meta="sem as dívidas" cls="projetado" />
          <Tile k="Otimizado" v={brl(dados.despesaOtimizada)} meta="com economia planejada" cls="meta" />
          <Tile k="Realizado (mês)" v={reg(dados.despesaRealizadaMes)} meta="confirmado" cls="confirmado" />
        </div>
      </section>

      <section>
        <div className="sh"><h2>Finanças pessoais</h2><span className="ln" /></div>
        <div className="grid two">
          <div className="card">
            <div className="ct">Despesas por categoria <span className="tag projetado">projetado</span></div>
            <div className="exp">
              {dados.despesasCategoria.map((d, i) => (
                <div className="row" key={i}>
                  <span className="lbl">{d.categoria}</span>
                  <span className="track"><i style={{ width: `${(d.valor / maxDesp) * 100}%` }} /></span>
                  <span className="amt">{brl(d.valor)}</span>
                </div>
              ))}
              {!dados.despesasCategoria.length && <div className="muted">Sem registros.</div>}
            </div>
          </div>
          <div className="card">
            <div className="ct">Dívidas e a receber</div>
            <div className="debt">
              {dados.dividas.map((d, i) => (
                <div className="d" key={i}>
                  <div className="nm">{d.nome}{d.juros ? <span className="tag crit">{d.juros}%/mês</span> : null}
                    {d.pagamento ? <small>pagando ~{brl(d.pagamento)}/mês</small> : null}</div>
                  <div className="val crit">{brl(d.principal)}</div>
                </div>
              ))}
              {dados.aReceber.map((a, i) => (
                <div className="d" key={`r${i}`}>
                  <div className="nm">{a.categoria} <span className="tag previsto">a receber</span>
                    {a.descricao ? <small>{a.descricao}</small> : null}</div>
                  <div className="val">{brl(a.valor)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

/* ---------- EMPRESAS ---------- */
function Empresas({ dados, empresa, setEmpresa }: { dados: DadosPainel; empresa: string | null; setEmpresa: (s: string | null) => void }) {
  if (empresa) {
    const u = dados.unidades.find((x) => x.slug === empresa);
    const movs = dados.movimentacoes.filter((m) => m.negocio === empresa);
    return (
      <section>
        <div className="sh">
          <button className="voltar" onClick={() => setEmpresa(null)}>← Empresas</button>
          <h2>{u?.nome ?? empresa}</h2><span className="ln" />
        </div>
        <div className="grid kpi">
          <Tile k="Receita (mês)" v={reg(u?.receitaMes ?? 0)} meta="confirmado" cls="confirmado" />
          <Tile k="Despesa (mês)" v={reg(u?.despesaMes ?? 0)} meta="confirmado" cls="confirmado" />
          <Tile k="Resultado (mês)" v={brl((u?.receitaMes ?? 0) - (u?.despesaMes ?? 0))} meta="receita − despesa" cls="informado" />
        </div>
        <div className="sh" style={{ marginTop: 18 }}><h3>Movimentações</h3><span className="ln" /></div>
        <Tabela movs={movs} />
      </section>
    );
  }
  return (
    <section>
      <div className="sh"><h2>Empresas</h2><span className="ln" /></div>
      <div className="grid units">
        {dados.unidades.map((u) => (
          <button className="card unit linkcard" key={u.slug} onClick={() => setEmpresa(u.slug)}>
            <div className="utop"><h3>{u.nome}</h3><span className={`st ${u.ativo ? 'on' : 'off'}`} /></div>
            <div className="l2"><span>Receita (mês)</span><b>{reg(u.receitaMes)}</b></div>
            <div className="l2"><span>Despesa (mês)</span><b>{reg(u.despesaMes)}</b></div>
            <div className="note">{u.ativo ? 'ativa' : 'inativa'} · toque para abrir</div>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ---------- MOVIMENTAÇÕES ---------- */
function Movimentacoes({ dados }: { dados: DadosPainel }) {
  return (
    <section>
      <div className="sh"><h2>Movimentações</h2><span className="ln" /></div>
      <div className="card"><Tabela movs={dados.movimentacoes} /></div>
    </section>
  );
}
function Tabela({ movs }: { movs: DadosPainel['movimentacoes'] }) {
  if (!movs.length) return <div className="muted" style={{ padding: 4 }}>Sem registros.</div>;
  return (
    <div className="tabwrap">
      <table className="tab">
        <thead><tr><th>Data</th><th>Empresa</th><th>Categoria</th><th>Tipo</th><th className="r">Valor</th><th>Classif.</th></tr></thead>
        <tbody>
          {movs.map((m) => (
            <tr key={m.id}>
              <td className="mut">{m.data}</td>
              <td className="mut">{m.negocio}</td>
              <td style={{ textTransform: 'capitalize' }}>{m.categoria}</td>
              <td><span className={dirCor(m.direcao)}>{m.direcao}</span></td>
              <td className="r num">{brl(m.valor)}</td>
              <td><span className={`tag ${clsTag(m.classificacao)}`}>{m.classificacao}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- CALENDÁRIO ---------- */
function Calendario({ dados }: { dados: DadosPainel }) {
  const aPagar = dados.calendario.filter((o) => o.tipo === 'despesa' && o.status !== 'pago').reduce((s, o) => s + o.valor, 0);
  return (
    <section>
      <div className="sh"><h2>Calendário — {dados.mes}/{dados.ano}</h2><span className="ln" /></div>
      <div className="grid kpi">
        <Tile k="Projeção de caixa (fim do mês)" v={brl(dados.projecaoCaixa)} meta="disponível + previstos" cls={dados.projecaoCaixa < 0 ? 'crit' : 'informado'} />
        <Tile k="Pró-labore do mês" v={brl(dados.proLabore.total)} meta={`${dados.proLabore.sextas} sextas × R$ 2.000`} cls="previsto" />
        <Tile k="A pagar no mês" v={brl(aPagar)} meta="previsto + atrasado" cls="projetado" />
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <div className="ct">Compromissos do mês</div>
        {!dados.calendario.length && <div className="muted">Sem recorrências cadastradas.</div>}
        <div className="cal">
          {dados.calendario.map((o, i) => (
            <div className="calrow" key={i}>
              <span className="caldata">{o.data.slice(0, 5)}</span>
              <span className="caldesc">{o.descricao}<small style={{ textTransform: 'capitalize' }}>{o.categoria}</small></span>
              <span className={`calval ${o.tipo === 'receita' ? 'rc-good' : 'rc-crit'}`}>{o.tipo === 'receita' ? '+' : '−'} {brl(o.valor)}</span>
              <span className={`tag ${o.status === 'atrasado' ? 'crit' : (o.status === 'pago' || o.status === 'recebido') ? 'confirmado' : ''}`}>{o.status}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- METAS ---------- */
function Metas({ dados }: { dados: DadosPainel }) {
  const m = dados.metas;
  if (!m || !m.temMetas) {
    return <section><div className="sh"><h2>Metas</h2><span className="ln" /></div><div className="card muted">Sem metas cadastradas ainda.</div></section>;
  }
  const fmt = (v: number, u: string) => (u === 'qtd' ? String(v) : u === 'USD' ? `US$ ${v.toLocaleString('pt-BR')}` : brl(v));
  return (
    <section>
      <div className="sh"><h2>Metas — {pad2(m.mes)}/{m.ano}</h2><span className="ln" /></div>
      <div className="grid kpi">
        <Tile k="Mínima (renda pessoal)" v={brl(m.consolidado.minima)} meta={`diário ~${brl(m.diario.minima)}`} cls="meta" />
        <Tile k="Alta performance" v={brl(m.consolidado.alta)} meta={`diário ~${brl(m.diario.alta)}`} cls="meta" />
        <Tile k="Máxima" v={brl(m.consolidado.maxima)} meta={`diário ~${brl(m.diario.maxima)}`} cls="meta" />
        <Tile k="Realizado" v={reg(m.realizado)} meta={`${m.percentMinima}% da mínima`} cls="confirmado" />
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <div className="ct">Acompanhamento da mínima</div>
        <div className="prog"><i style={{ width: `${Math.min(100, m.percentMinima)}%` }} /></div>
        <div className="l2" style={{ marginTop: 10 }}><span>Falta</span><b>{brl(m.faltaMinima)}</b></div>
        <div className="l2"><span>Dias restantes</span><b>{m.diasRestantes}</b></div>
        <div className="l2"><span>Diário necessário</span><b>{brl(m.diarioNecessario)}</b></div>
        {!m.mesAtivo && <div className="note">Metas de {pad2(m.mes)}/{m.ano} — realizado começa a contar quando o mês iniciar. Dezembro é preparação.</div>}
      </div>

      <div className="sh" style={{ marginTop: 18 }}><h3>Por negócio — renda pessoal</h3><span className="ln" /></div>
      <div className="card tabwrap">
        <table className="tab">
          <thead><tr><th>Negócio</th><th className="r">Mínima</th><th className="r">Alta</th><th className="r">Máxima</th></tr></thead>
          <tbody>
            {m.fontes.map((f) => (
              <tr key={f.fonte}>
                <td>{f.nome}</td>
                <td className="r num">{f.renda ? brl(f.renda.minima) : '—'}</td>
                <td className="r num">{f.renda ? brl(f.renda.alta) : '—'}</td>
                <td className="r num">{f.renda ? brl(f.renda.maxima) : '—'}</td>
              </tr>
            ))}
            <tr style={{ fontWeight: 600 }}>
              <td>Total</td>
              <td className="r num">{brl(m.consolidado.minima)}</td>
              <td className="r num">{brl(m.consolidado.alta)}</td>
              <td className="r num">{brl(m.consolidado.maxima)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="sh" style={{ marginTop: 18 }}><h3>Indicadores operacionais</h3><span className="ln" /></div>
      <div className="card tabwrap">
        <table className="tab">
          <thead><tr><th>Negócio</th><th>Indicador</th><th className="r">Mínima</th><th className="r">Alta</th><th className="r">Máxima</th></tr></thead>
          <tbody>
            {m.fontes.flatMap((f) => f.indicadores.map((ind, i) => (
              <tr key={`${f.fonte}-${ind.indicador}-${i}`}>
                <td>{f.nome}</td>
                <td style={{ textTransform: 'capitalize' }}>{ind.indicador}</td>
                <td className="r num">{fmt(ind.minima, ind.unidade)}</td>
                <td className="r num">{fmt(ind.alta, ind.unidade)}</td>
                <td className="r num">{fmt(ind.maxima, ind.unidade)}</td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ---------- PLANO DE AÇÃO ---------- */
const PRIO_TAG: Record<string, string> = { alta: 'crit', media: 'projetado', baixa: 'informado' };
const PRIO_LBL: Record<string, string> = { alta: 'alta', media: 'média', baixa: 'baixa' };
const STATUS_TAG: Record<string, string> = { feito: 'confirmado', andamento: 'previsto', pendente: 'informado' };
const STATUS_LBL: Record<string, string> = { feito: 'feito', andamento: 'em andamento', pendente: 'pendente' };

const PROX_STATUS: Record<string, string> = { pendente: 'andamento', andamento: 'feito', feito: 'pendente' };

function PlanoAcao({ dados }: { dados: DadosPainel }) {
  const plano = dados.plano;
  const [status, setStatus] = useState<Record<number, string>>(() => {
    const m: Record<number, string> = {};
    for (const n of plano) for (const a of n.acoes) m[a.id] = a.status;
    return m;
  });
  const [salvando, setSalvando] = useState<number | null>(null);

  if (!plano || !plano.length) {
    return <section><div className="sh"><h2>Plano de ação</h2><span className="ln" /></div><div className="card muted">Sem plano cadastrado ainda.</div></section>;
  }

  async function alternar(id: number) {
    const atual = status[id] ?? 'pendente';
    const novo = PROX_STATUS[atual] ?? 'pendente';
    setStatus((s) => ({ ...s, [id]: novo }));
    setSalvando(id);
    try {
      const r = await fetch('/api/ingrid/plano', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, status: novo }) });
      if (!r.ok) throw new Error();
    } catch { setStatus((s) => ({ ...s, [id]: atual })); } // reverte em erro
    finally { setSalvando(null); }
  }

  const todas = plano.flatMap((n) => n.acoes);
  const totalAcoes = todas.length;
  const feitas = todas.filter((a) => (status[a.id] ?? a.status) === 'feito').length;

  return (
    <section>
      <div className="sh"><h2>Plano de ação</h2><span className="ln" /></div>
      <div className="note" style={{ marginTop: 0, marginBottom: 14 }}>
        Dezembro é preparação, janeiro é execução. {feitas} de {totalAcoes} ações concluídas. Clique em uma ação para avançar o status (pendente → em andamento → feito). Também dá pra falar com a Ingrid: &ldquo;concluí a reativação das campanhas&rdquo;.
      </div>
      <div className="planogrid">
        {plano.map((n) => (
          <div className="card plano" key={n.negocio}>
            <div className="planohd">{n.nome}</div>
            {n.foco && <div className="l2"><span>Foco</span><b className="pf">{n.foco}</b></div>}
            {n.gargalo && <div className="l2"><span>Gargalo</span><b className="pf">{n.gargalo}</b></div>}
            {n.metaDez && <div className="l2"><span>Meta dez</span><b className="pf">{n.metaDez}</b></div>}
            <ul className="acoes">
              {n.acoes.map((a) => {
                const st = status[a.id] ?? a.status;
                return (
                  <li key={a.id} className={st === 'feito' ? 'ok' : ''}>
                    <button type="button" className="acrow" onClick={() => alternar(a.id)} disabled={salvando === a.id} title="Clique para avançar o status">
                      <span className="atxt">{a.acao}</span>
                      <span className="ameta">
                        <span className={`tag ${PRIO_TAG[a.prioridade] ?? 'informado'}`}>{PRIO_LBL[a.prioridade] ?? a.prioridade}</span>
                        {a.prazo && <span className="aprazo">{a.prazo}</span>}
                        <span className={`tag ${STATUS_TAG[st] ?? 'informado'}`}>{STATUS_LBL[st] ?? st}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {dados.historico.length > 0 && (
        <>
          <div className="sh" style={{ marginTop: 18 }}><h3>Histórico de alterações</h3><span className="ln" /></div>
          <div className="card tabwrap">
            <table className="tab">
              <thead><tr><th>Quando</th><th>Tipo</th><th>O quê</th><th>De → Para</th><th>Origem</th></tr></thead>
              <tbody>
                {dados.historico.map((h) => (
                  <tr key={h.id}>
                    <td className="num">{h.data}</td>
                    <td style={{ textTransform: 'capitalize' }}>{h.tipo}</td>
                    <td>{h.alvo}</td>
                    <td>{h.de ?? '—'} → <b>{h.para ?? '—'}</b></td>
                    <td>{h.origem}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/* ---------- CHAT ---------- */
function Chat() {
  const [msgs, setMsgs] = useState<Msg[]>([
    { de: 'ingrid', texto: 'Oi, mestre. Sou a Ingrid. Pergunte do seu financeiro ou registre aqui mesmo (ex.: "30 mercado", "quanto falta pra meta?"). Fica tudo sincronizado com o WhatsApp.' },
  ]);
  const [txt, setTxt] = useState('');
  const [carregando, setCarregando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, carregando]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const m = txt.trim();
    if (!m || carregando) return;
    setMsgs((x) => [...x, { de: 'herik', texto: m }]); setTxt(''); setCarregando(true);
    try {
      const r = await fetch('/api/ingrid/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mensagem: m }) });
      const d = await r.json().catch(() => ({ ok: false }));
      setMsgs((x) => [...x, { de: 'ingrid', texto: d.ok ? d.resposta : (d.erro || 'Não consegui responder agora.') }]);
    } catch { setMsgs((x) => [...x, { de: 'ingrid', texto: 'Erro de conexão.' }]); }
    finally { setCarregando(false); }
  }

  return (
    <section className="chatview">
      <div className="sh"><h2>Chat com a Ingrid</h2><span className="ln" /></div>
      <div className="card chatcard">
        <div className="msgs">
          {msgs.map((m, i) => (
            <div key={i} className={`msg ${m.de}`}><div className="bolha">{m.texto}</div></div>
          ))}
          {carregando && <div className="msg ingrid"><div className="bolha dig">digitando…</div></div>}
          <div ref={fim} />
        </div>
        <form className="entrada" onSubmit={enviar}>
          <input value={txt} onChange={(e) => setTxt(e.target.value)} placeholder='Pergunte ou registre (ex.: "30 mercado")' />
          <button type="submit" disabled={carregando || !txt.trim()}>Enviar</button>
        </form>
      </div>
    </section>
  );
}

/* ---------- COMPARTILHADOS ---------- */
function Tile({ k, v, meta, cls }: { k: string; v: string; meta: string; cls: string }) {
  return (
    <div className="card tile">
      <div className="tk">{k} <span className={`tag ${cls}`}>{rotuloCls(cls)}</span></div>
      <div className={`tv ${cls === 'crit' ? 'cr' : ''}`}>{v}</div>
      <div className="tm">{meta}</div>
    </div>
  );
}
function rotuloCls(c: string) {
  return c === 'confirmado' ? 'confirmado' : c === 'informado' ? 'informado' : c === 'projetado' ? 'projetado'
    : c === 'previsto' ? 'previsto' : c === 'meta' ? 'meta' : c === 'crit' ? 'atenção' : c;
}
function Legenda() {
  return (
    <div className="legenda">
      <span><i className="sw confirmado" /> confirmado</span>
      <span><i className="sw informado" /> informado</span>
      <span><i className="sw estimado" /> estimado</span>
      <span><i className="sw projetado" /> projetado</span>
      <span><i className="sw previsto" /> previsto</span>
    </div>
  );
}

const CSS = `
/* Isola o painel da Ingrid do cabeçalho/nav do CRM (confidencial e separado). */
.topo{display:none!important}
.conteudo{padding:0!important;margin:0!important;max-width:none!important}
:root{--bg:#eef1f4;--surface:#fff;--surface2:#f6f8fa;--line:#dce1e7;--fg:#121820;--muted:#5a6572;--faint:#8b96a3;
  --accent:#0e7c86;--accent-soft:#0e7c8618;--good:#1f9254;--warn:#b7791f;--crit:#c23b3b;--crit-soft:#c23b3b14;
  --info:#0e7c86;--estim:#8b96a3;--prev:#6d4bd1;--meta:#b7791f;--shadow:0 1px 2px #0b172808,0 6px 20px #0b17280d;
  --ffh:"Space Grotesk",ui-sans-serif,system-ui,sans-serif;--ffb:Inter,ui-sans-serif,system-ui,sans-serif}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0c1014;--surface:#151b22;--surface2:#1b232c;--line:#2a333d;
  --fg:#eaeef3;--muted:#9aa6b2;--faint:#6b7682;--accent:#3bd6c6;--accent-soft:#3bd6c61f;--good:#43c57e;--warn:#e0b24a;
  --crit:#ef6b6b;--crit-soft:#ef6b6b1c;--info:#3bd6c6;--estim:#6b7682;--prev:#a68bff;--meta:#e0b24a;
  --shadow:0 1px 2px #00000040,0 8px 26px #00000055;color-scheme:dark}}
.ig *{box-sizing:border-box}
.ig{background:var(--bg);color:var(--fg);font-family:var(--ffb);min-height:100vh}
.ig h2,.ig h3{font-family:var(--ffh);font-weight:600;margin:0}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;background:var(--surface);
  border-bottom:1px solid var(--line);padding:12px max(16px,env(safe-area-inset-left)) 12px max(16px,env(safe-area-inset-left))}
.brand{display:flex;align-items:baseline;gap:10px;min-width:0}
.logo{font-family:var(--ffh);font-weight:600;letter-spacing:.14em;color:var(--accent);font-size:1.25rem}
.bsub{color:var(--muted);font-size:.74rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.flex1{flex:1}
.pill{font-size:.68rem;padding:4px 9px;border-radius:999px;border:1px solid var(--accent-soft);color:var(--accent);background:var(--accent-soft)}
.sair{background:transparent;border:1px solid var(--line);color:var(--muted);border-radius:8px;padding:6px 12px;font-size:.8rem;cursor:pointer}
.body{display:flex;gap:0;max-width:1180px;margin:0 auto}
.side{flex:none;width:210px;padding:18px 12px;display:flex;flex-direction:column;gap:4px;border-right:1px solid var(--line);
  position:sticky;top:56px;align-self:flex-start;max-height:calc(100vh - 56px);overflow-y:auto}
.nav{display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:9px;font-size:.88rem;color:var(--muted);
  background:none;border:none;text-align:left;width:100%;cursor:pointer;font-family:inherit}
.nav.ativo{background:var(--accent-soft);color:var(--accent);font-weight:600}
.nav.off{opacity:.6;cursor:default}
.nav i{margin-left:auto;font-style:normal;font-size:.6rem;color:var(--faint);border:1px solid var(--line);padding:1px 5px;border-radius:5px}
.main{flex:1;min-width:0;padding:18px max(16px,env(safe-area-inset-right)) 48px}
section{margin-bottom:28px}
.sh{display:flex;align-items:center;gap:10px;margin-bottom:12px}
.sh h2{font-size:1rem}.sh h3{font-size:.9rem}
.ln{flex:1;height:1px;background:var(--line)}
.voltar{background:none;border:1px solid var(--line);color:var(--muted);border-radius:8px;padding:4px 10px;font-size:.78rem;cursor:pointer}
.grid{display:grid;gap:12px}
.kpi{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
.units{grid-template-columns:repeat(auto-fit,minmax(230px,1fr))}
.two{grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:15px 16px;box-shadow:var(--shadow);min-width:0}
.linkcard{cursor:pointer;text-align:left;font-family:inherit;color:inherit;display:block}
.linkcard:hover{border-color:var(--accent)}
.tile .tk{font-size:.72rem;color:var(--muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tile .tv{font-family:var(--ffh);font-size:1.45rem;font-weight:600;margin-top:6px;font-variant-numeric:tabular-nums}
.tile .tv.cr{color:var(--crit)}
.tile .tm{font-size:.72rem;color:var(--faint);margin-top:3px}
.tag{font-size:.58rem;letter-spacing:.04em;text-transform:uppercase;padding:2px 6px;border-radius:5px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.tag.confirmado{color:var(--good);border-color:color-mix(in srgb,var(--good) 40%,transparent)}
.tag.informado{color:var(--info);border-color:var(--accent-soft);background:var(--accent-soft)}
.tag.estimado{color:var(--estim)}
.tag.projetado{color:var(--meta);border-color:color-mix(in srgb,var(--meta) 35%,transparent)}
.tag.previsto{color:var(--prev);border-color:color-mix(in srgb,var(--prev) 35%,transparent)}
.tag.meta{color:var(--meta);border-color:color-mix(in srgb,var(--meta) 35%,transparent)}
.tag.crit{color:var(--crit);border-color:color-mix(in srgb,var(--crit) 40%,transparent);background:var(--crit-soft)}
.legenda,.legs{display:flex;flex-wrap:wrap;gap:12px 16px;margin-top:12px;font-size:.72rem;color:var(--muted)}
.legenda span,.legs span{display:flex;align-items:center;gap:6px}
.sw{width:10px;height:10px;border-radius:3px;display:inline-block}
.sw.confirmado{background:var(--good)}.sw.informado{background:var(--info)}.sw.estimado{background:var(--estim)}
.sw.projetado{background:var(--meta)}.sw.previsto{background:var(--prev)}
.sw.meta{background:var(--accent-soft);border:1px solid var(--accent)}.sw.real{background:var(--accent)}
.chartwrap{display:flex;gap:10px}
.yaxis{flex:none;display:flex;flex-direction:column;justify-content:space-between;height:170px;padding-top:8px;font-size:.58rem;color:var(--faint);text-align:right;font-variant-numeric:tabular-nums}
.chart{flex:1;min-width:0;display:flex;align-items:flex-end;gap:8px;height:170px;padding-top:8px;overflow-x:auto;border-left:1px solid var(--line);border-bottom:1px solid var(--line);padding-left:8px}
.col{flex:1;min-width:20px;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%}
.bars{flex:1;width:100%;display:flex;align-items:flex-end;justify-content:center;gap:2px}
.bar{width:40%;max-width:14px;border-radius:4px 4px 0 0;align-self:flex-end}
.bar.meta{background:var(--accent-soft);border:1px solid var(--accent);border-bottom:none}
.bar.real{background:var(--accent)}
.mo{font-size:.62rem;color:var(--faint)}
.muted{color:var(--muted)}
.ct{font-size:.74rem;color:var(--muted);margin-bottom:12px;display:flex;gap:8px;align-items:center}
.exp{display:flex;flex-direction:column;gap:9px}
.exp .row{display:grid;grid-template-columns:92px 1fr auto;gap:10px;align-items:center;font-size:.82rem}
.exp .lbl{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:capitalize}
.exp .track{height:8px;border-radius:999px;background:var(--surface2);overflow:hidden}
.exp .track i{display:block;height:100%;background:var(--accent);opacity:.85}
.exp .amt{font-size:.8rem;font-variant-numeric:tabular-nums}
.unit .utop{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.unit h3{font-size:.95rem}
.st{width:8px;height:8px;border-radius:50%}.st.on{background:var(--good)}.st.off{background:var(--faint)}
.l2{display:flex;justify-content:space-between;font-size:.82rem;color:var(--muted);margin-top:4px}
.l2 b{color:var(--fg);font-variant-numeric:tabular-nums}
.planogrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
@media(max-width:820px){.planogrid{grid-template-columns:1fr}}
.card.plano{display:flex;flex-direction:column}
.planohd{font-size:1rem;font-weight:600;margin-bottom:10px}
.plano .l2{align-items:flex-start;gap:16px}
.plano .l2 span{flex:0 0 64px}
.plano b.pf{color:var(--fg);font-weight:400;text-align:right;font-variant-numeric:normal}
.acoes{list-style:none;margin:12px 0 0;padding:12px 0 0;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:10px}
.acoes li{display:flex;flex-direction:column;gap:6px}
.acoes li.ok .atxt{color:var(--muted);text-decoration:line-through}
.atxt{font-size:.86rem;line-height:1.3}
.ameta{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.aprazo{font-size:.7rem;color:var(--faint);font-variant-numeric:tabular-nums}
.acrow{display:flex;flex-direction:column;gap:6px;width:100%;text-align:left;background:none;border:0;padding:6px 8px;margin:-6px -8px;border-radius:7px;cursor:pointer;color:inherit;font:inherit}
.acrow:hover{background:var(--accent-soft)}
.acrow:disabled{opacity:.6;cursor:default}
.note{font-size:.74rem;color:var(--faint);margin-top:8px}
.debt{display:flex;flex-direction:column;gap:12px}
.debt .d{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
.debt .nm{font-size:.85rem;display:flex;flex-direction:column;gap:2px}
.debt .nm small{color:var(--muted);font-size:.74rem}
.debt .val{font-family:var(--ffh);font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.debt .val.crit{color:var(--crit)}
.tabwrap{overflow-x:auto}
.tab{width:100%;border-collapse:collapse;font-size:.82rem}
.tab th{text-align:left;color:var(--faint);font-weight:500;font-size:.68rem;text-transform:uppercase;letter-spacing:.04em;padding:6px 8px;border-bottom:1px solid var(--line)}
.tab td{padding:8px;border-bottom:1px solid var(--line)}
.tab .r{text-align:right}.tab .num{font-variant-numeric:tabular-nums}.tab .mut{color:var(--muted)}
.rc-good{color:var(--good)}.rc-crit{color:var(--crit)}.rc-mut{color:var(--muted)}
.prog{height:10px;border-radius:999px;background:var(--surface2);overflow:hidden;border:1px solid var(--line)}
.prog>i{display:block;height:100%;background:linear-gradient(90deg,var(--accent),color-mix(in srgb,var(--accent) 60%,var(--fg)))}
.cal{display:flex;flex-direction:column}
.calrow{display:grid;grid-template-columns:50px 1fr auto auto;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid var(--line);font-size:.85rem}
.calrow:last-child{border-bottom:none}
.caldata{color:var(--muted);font-variant-numeric:tabular-nums}
.caldesc{display:flex;flex-direction:column;min-width:0}
.caldesc small{color:var(--faint);font-size:.72rem}
.calval{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}
.chatview{display:flex;flex-direction:column}
.chatcard{display:flex;flex-direction:column;height:min(70vh,560px);padding:0;overflow:hidden}
.msgs{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px}
.msg{display:flex}.msg.herik{justify-content:flex-end}
.bolha{max-width:80%;padding:9px 13px;border-radius:14px;font-size:.88rem;white-space:pre-wrap;line-height:1.4}
.msg.ingrid .bolha{background:var(--surface2);border:1px solid var(--line);border-bottom-left-radius:4px}
.msg.herik .bolha{background:var(--accent);color:#06211f;border-bottom-right-radius:4px}
.bolha.dig{color:var(--muted)}
.entrada{display:flex;gap:8px;padding:12px;border-top:1px solid var(--line)}
.entrada input{flex:1;min-width:0;background:var(--surface2);border:1px solid var(--line);border-radius:10px;color:var(--fg);padding:10px 12px;font-size:.9rem;outline:none}
.entrada input:focus{border-color:var(--accent)}
.entrada button{background:var(--accent);color:#06211f;border:none;border-radius:10px;padding:0 16px;font-weight:600;cursor:pointer}
.entrada button:disabled{opacity:.5;cursor:default}
.ft{color:var(--faint);font-size:.74rem;margin-top:10px}
@media (max-width:760px){.body{flex-direction:column}.side{width:auto;flex-direction:row;flex-wrap:wrap;min-height:0;border-right:none;border-bottom:1px solid var(--line);position:static;max-height:none;top:auto}.nav{width:auto}.nav i{display:none}}
`;
