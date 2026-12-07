'use client';
import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';

// Casca global do CRM Truckfort 2.0. Toda página herda este menu lateral e identidade bordô,
// SEM duplicar código. Filtra as áreas pela permissão do usuário. A Ingrid e as telas de
// login/convite renderizam sem a casca (mantêm a própria identidade / tela limpa).

interface ItemNav { area: string; label: string; href?: string }
const NAV: ItemNav[] = [
  { area: 'geral', label: 'Visão geral', href: '/comercial' },
  { area: 'funil', label: 'Funil comercial', href: '/comercial/funil' },
  { area: 'clientes', label: 'Clientes e leads', href: '/comercial/clientes' },
  { area: 'atendimento', label: 'Atendimento', href: '/comercial/atendimento' },
  { area: 'tarefas', label: 'Tarefas e retornos' },
  { area: 'equipamentos', label: 'Equipamentos' },
  { area: 'cruzamentos', label: 'Cruzamentos' },
  { area: 'oportunidades', label: 'Oportunidades' },
  { area: 'marketing', label: 'Marketing', href: '/marketing' },
  { area: 'desempenho', label: 'Desempenho' },
  { area: 'auditoria', label: 'Auditoria', href: '/comercial/auditoria' },
  { area: 'config', label: 'Configurações', href: '/comercial/config' },
];

function ehTelaLimpa(path: string): boolean {
  return path.startsWith('/ingrid') || path.startsWith('/acesso') || path === '/entrar' || path === '/sem-acesso' || path === '/comercial/entrar';
}

export default function AppChrome({ logado, nome, areas, children }: { logado: boolean; nome: string; areas: string[]; children: React.ReactNode }) {
  const path = usePathname() || '/';
  const [aberto, setAberto] = useState(false);
  const [naoLidas, setNaoLidas] = useState(0);
  const temAtend = areas.includes('atendimento');

  // Badge de conversas não lidas no menu Atendimento (atualiza sozinho).
  useEffect(() => {
    if (!temAtend) return;
    let vivo = true;
    const carregar = async () => {
      try { const r = await fetch('/comercial/atendimento/naolidas', { cache: 'no-store' }); const d = await r.json(); if (vivo && d.ok) setNaoLidas(d.total || 0); } catch { /* silencioso */ }
    };
    carregar();
    const t = setInterval(carregar, 15000);
    return () => { vivo = false; clearInterval(t); };
  }, [temAtend, path]);

  if (ehTelaLimpa(path)) return <>{children}</>;

  const permitidos = NAV.filter((n) => areas.includes(n.area));
  // item ativo = href que é o maior prefixo do caminho atual
  let ativo = '';
  for (const n of permitidos) {
    if (n.href && (path === n.href || (n.href !== '/' && path.startsWith(n.href))) && n.href.length > ativo.length) ativo = n.href;
  }

  async function sair() {
    try { await fetch('/api/comercial/sair', { method: 'POST' }); } catch { /* ignore */ }
    window.location.href = '/entrar';
  }

  return (
    <div className={`crm ${aberto ? 'aberto' : ''}`}>
      <div className="crm-topbar">
        <button className="burger" onClick={() => setAberto((v) => !v)} aria-label="Menu">☰</button>
        <span className="tb-logo">TRUCKFORT</span>
      </div>
      <div className="crm-backdrop" onClick={() => setAberto(false)} />
      <aside className="crm-side" onClick={() => setAberto(false)}>
        <div className="crm-brand"><span className="crm-logo">TRUCKFORT</span><span className="crm-sub">CRM comercial</span></div>
        <nav className="crm-nav">
          {permitidos.map((n) => n.href
            ? <Link key={n.area} href={n.href} className={`crm-item ${n.href === ativo ? 'on' : ''}`}>{n.label}{n.area === 'atendimento' && naoLidas > 0 ? <span className="crm-badge">{naoLidas}</span> : null}</Link>
            : <span key={n.area} className="crm-item off">{n.label}<i>em breve</i></span>)}
        </nav>
        {logado && (
          <div className="crm-userbox">
            <b>{nome}</b>
            <button className="crm-sairbtn" onClick={sair}>Sair</button>
          </div>
        )}
      </aside>
      <main className="crm-main">{children}</main>
    </div>
  );
}
