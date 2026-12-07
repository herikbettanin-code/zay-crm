'use client';
import { useState } from 'react';

// Telefone com ações: copiar, ligar (tel:) e abrir WhatsApp (wa.me). Não inventa número.
// Recebe os dígitos como estão no banco; normaliza só para montar os links (DDI 55 do Brasil).

function soDigitos(s: string | null | undefined): string { return (s ?? '').replace(/\D/g, ''); }
function comDDI(d: string): string { if (!d) return ''; if (d.startsWith('55')) return d; if (d.length <= 11) return '55' + d; return d; }
function formatar(d: string): string {
  const n = d.startsWith('55') ? d.slice(2) : d;
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return d;
}

export default function Fone({ whatsapp, telefone }: { whatsapp?: string | null; telefone?: string | null }) {
  const [copiado, setCopiado] = useState(false);
  const raw = soDigitos(whatsapp) || soDigitos(telefone);
  if (!raw) return <span className="crm-muted">sem telefone cadastrado</span>;
  const ddi = comDDI(raw);

  async function copiar() {
    try { await navigator.clipboard.writeText(formatar(raw)); setCopiado(true); setTimeout(() => setCopiado(false), 1500); }
    catch { /* alguns navegadores bloqueiam; o número está visível para copiar manual */ }
  }

  return (
    <span className="fone">
      <span className="num">{formatar(raw)}</span>
      <button type="button" onClick={copiar} title="Copiar">{copiado ? '✓ copiado' : 'copiar'}</button>
      <a className="tel" href={`tel:+${ddi}`}>ligar</a>
      <a className="wa" href={`https://wa.me/${ddi}`} target="_blank" rel="noreferrer">WhatsApp</a>
    </span>
  );
}
