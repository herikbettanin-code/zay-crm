'use client';
import { useState } from 'react';

// Mostra o link de convite e permite copiar.
export default function CopiarLink({ url }: { url: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 1500); } catch { /* visível para copiar manual */ }
  }
  return (
    <div>
      <div className="crm-muted" style={{ wordBreak: 'break-all', fontSize: 12 }}>{url}</div>
      <button type="button" className="crm-btn sec" style={{ marginTop: 6, fontSize: 12 }} onClick={copiar}>{copiado ? '✓ copiado' : 'copiar link'}</button>
    </div>
  );
}
