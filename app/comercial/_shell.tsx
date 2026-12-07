import Link from 'next/link';

// Casca visual do CRM Truckfort 2.0 (Fase 1): menu lateral fixo, identidade bordô/branco/cinza.
// Autocontida: injeta o próprio CSS e esconde o topo global, sem alterar as outras páginas.
// As áreas ainda não construídas aparecem como "em breve" (sem link).

export type AreaCRM =
  | 'geral' | 'funil' | 'clientes' | 'atendimento' | 'tarefas' | 'equipamentos'
  | 'cruzamentos' | 'oportunidades' | 'marketing' | 'desempenho' | 'auditoria' | 'config';

const NAV: { area: AreaCRM; label: string; href?: string }[] = [
  { area: 'geral', label: 'Visão geral', href: '/comercial' },
  { area: 'funil', label: 'Funil comercial' },
  { area: 'clientes', label: 'Clientes e leads', href: '/comercial/clientes' },
  { area: 'atendimento', label: 'Atendimento', href: '/comercial/atendimento' },
  { area: 'tarefas', label: 'Tarefas e retornos' },
  { area: 'equipamentos', label: 'Equipamentos' },
  { area: 'cruzamentos', label: 'Cruzamentos', href: '/comercial' },
  { area: 'oportunidades', label: 'Oportunidades' },
  { area: 'marketing', label: 'Marketing', href: '/marketing' },
  { area: 'desempenho', label: 'Desempenho' },
  { area: 'auditoria', label: 'Auditoria', href: '/comercial/auditoria' },
  { area: 'config', label: 'Configurações' },
];

export default function Shell({ ativo, titulo, acao, children }: { ativo: AreaCRM; titulo: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="crm">
      <style>{CSS}</style>
      <aside className="crm-side">
        <div className="crm-brand"><span className="crm-logo">TRUCKFORT</span><span className="crm-sub">CRM comercial</span></div>
        <nav className="crm-nav">
          {NAV.map((n) => n.href
            ? <Link key={n.area} href={n.href} className={`crm-item ${n.area === ativo ? 'on' : ''}`}>{n.label}</Link>
            : <span key={n.area} className="crm-item off">{n.label}<i>em breve</i></span>)}
        </nav>
      </aside>
      <main className="crm-main">
        <header className="crm-head"><h1>{titulo}</h1><span className="crm-flex" />{acao}</header>
        {children}
      </main>
    </div>
  );
}

const CSS = `
.topo{display:none!important}
.conteudo{padding:0!important;max-width:none!important;margin:0!important}
.crm{--bord:#7a1f2b;--bord-dark:#5c1720;--bord-soft:#f4e9ea;--bg:#f6f7f9;--surface:#fff;--line:#e3e7eb;--ink:#1b2127;--steel:#6b7685;--silver:#aab4bf;
  display:flex;min-height:100vh;background:var(--bg);color:var(--ink);font-size:15px}
.crm *{box-sizing:border-box}
.crm-side{flex:0 0 232px;background:var(--surface);border-right:1px solid var(--line);padding:20px 14px;position:sticky;top:0;height:100vh;overflow-y:auto}
.crm-brand{padding:4px 10px 18px}
.crm-logo{display:block;font-weight:800;letter-spacing:.14em;color:var(--bord);font-size:16px}
.crm-sub{display:block;font-size:12px;color:var(--steel);margin-top:2px}
.crm-nav{display:flex;flex-direction:column;gap:2px}
.crm-item{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-radius:9px;color:var(--ink);text-decoration:none;font-size:14px}
.crm-item:hover{background:var(--bord-soft)}
.crm-item.on{background:var(--bord);color:#fff;font-weight:600}
.crm-item.off{color:var(--silver);cursor:default}
.crm-item.off:hover{background:transparent}
.crm-item i{font-style:normal;font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--silver);border:1px solid var(--line);border-radius:5px;padding:1px 5px}
.crm-main{flex:1;min-width:0;padding:22px 26px 60px;max-width:1200px}
.crm-head{display:flex;align-items:center;gap:12px;margin-bottom:18px}
.crm-head h1{font-size:20px;margin:0;color:var(--ink)}
.crm-flex{flex:1}
.crm a.voltar{color:var(--bord);text-decoration:none;font-size:14px}
/* busca */
.crm-busca{display:flex;gap:8px;margin-bottom:16px}
.crm-busca input{flex:1;padding:10px 12px;border:1px solid var(--line);border-radius:9px;font-size:14px;background:var(--surface)}
.crm-busca button{padding:10px 16px;border:0;border-radius:9px;background:var(--bord);color:#fff;font-weight:600;cursor:pointer}
/* tabela/cartões */
.crm-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px}
.crm-tab{width:100%;border-collapse:collapse;font-size:14px}
.crm-tab th{text-align:left;color:var(--steel);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.03em;padding:8px 10px;border-bottom:1px solid var(--line)}
.crm-tab td{padding:10px;border-bottom:1px solid var(--line);vertical-align:top}
.crm-tab tr:last-child td{border-bottom:0}
.crm-tab a.nome{color:var(--bord);text-decoration:none;font-weight:600}
.crm-muted{color:var(--steel);font-size:12px}
.crm-vazio{color:var(--steel);padding:12px 2px}
.crm-tagn{display:inline-block;font-size:11px;background:var(--bord-soft);color:var(--bord);border-radius:6px;padding:2px 7px;font-weight:600}
.crm-optout{font-size:11px;color:#b23;border:1px solid #e7c3c7;border-radius:6px;padding:1px 6px}
/* ficha */
.crm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media(max-width:820px){.crm-grid2{grid-template-columns:1fr}.crm-side{flex-basis:180px}}
.crm-l{display:flex;justify-content:space-between;gap:12px;font-size:14px;padding:6px 0;border-bottom:1px solid var(--line)}
.crm-l:last-child{border-bottom:0}
.crm-l span{color:var(--steel)}
.crm-l b{font-weight:600;text-align:right}
.crm-sec{font-size:13px;font-weight:700;color:var(--ink);margin:0 0 10px;text-transform:uppercase;letter-spacing:.03em}
/* fone */
.fone{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fone .num{font-variant-numeric:tabular-nums;font-weight:600}
.fone a,.fone button{display:inline-flex;align-items:center;gap:4px;font-size:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:7px;padding:4px 9px;text-decoration:none;cursor:pointer}
.fone a.wa{border-color:#bfe3c8;color:#1b7a3d}
.fone a.tel{border-color:#cdd9ef;color:#2b5fb0}
.fone button:hover,.fone a:hover{background:var(--bord-soft)}
.hist{list-style:none;margin:0;padding:0}
.hist li{padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}
.hist li:last-child{border-bottom:0}
.hist .meta{font-size:11px;color:var(--steel);text-transform:uppercase;letter-spacing:.03em}
`;
