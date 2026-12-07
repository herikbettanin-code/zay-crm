'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginIngrid() {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const router = useRouter();

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setCarregando(true); setErro('');
    try {
      const r = await fetch('/api/ingrid/auth', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ senha }),
      });
      const d = await r.json().catch(() => ({ ok: false }));
      if (d.ok) { router.push('/ingrid'); router.refresh(); }
      else setErro(d.erro || 'Não foi possível entrar.');
    } catch { setErro('Erro de conexão.'); }
    finally { setCarregando(false); }
  }

  return (
    <div className="wrap">
      <style>{`
        /* Isola o painel da Ingrid do cabeçalho/nav do CRM (confidencial e separado). */
        .topo{display:none!important}
        .conteudo{padding:0!important;margin:0!important;max-width:none!important}
        :root{--bg:#0c1014;--card:#151b22;--line:#2a333d;--fg:#eaeef3;--muted:#9aa6b2;--accent:#3bd6c6;--crit:#ef6b6b}
        *{box-sizing:border-box}
        .wrap{min-height:100vh;display:grid;place-items:center;background:
          radial-gradient(1200px 600px at 50% -10%, #12313010, transparent),var(--bg);
          color:var(--fg);font-family:Inter,ui-sans-serif,system-ui,sans-serif;padding:24px}
        .card{width:100%;max-width:360px;background:var(--card);border:1px solid var(--line);
          border-radius:16px;padding:28px 24px;box-shadow:0 20px 60px #00000055}
        .logo{font-family:"Space Grotesk",ui-sans-serif,system-ui,sans-serif;font-weight:600;
          letter-spacing:.18em;color:var(--accent);font-size:1.5rem;text-align:center}
        .sub{color:var(--muted);font-size:.8rem;text-align:center;margin:6px 0 22px}
        label{display:block;font-size:.78rem;color:var(--muted);margin-bottom:6px}
        input{width:100%;background:#0e141a;border:1px solid var(--line);border-radius:10px;
          color:var(--fg);padding:11px 12px;font-size:1rem;outline:none}
        input:focus{border-color:var(--accent)}
        button{width:100%;margin-top:16px;background:var(--accent);color:#06211f;border:none;
          border-radius:10px;padding:12px;font-weight:600;font-size:1rem;cursor:pointer}
        button:disabled{opacity:.6;cursor:default}
        .erro{color:var(--crit);font-size:.82rem;margin-top:12px;text-align:center}
        .lock{color:var(--muted);font-size:.72rem;text-align:center;margin-top:18px}
      `}</style>
      <form className="card" onSubmit={entrar}>
        <div className="logo">INGRID</div>
        <div className="sub">Diretoria Financeira & Estratégica</div>
        <label htmlFor="senha">Senha de acesso</label>
        <input id="senha" type="password" value={senha} autoComplete="current-password"
          onChange={(e) => setSenha(e.target.value)} autoFocus />
        <button type="submit" disabled={carregando || !senha}>{carregando ? 'Entrando…' : 'Entrar'}</button>
        {erro && <div className="erro">{erro}</div>}
        <div className="lock">🔒 Painel privado · acesso exclusivo</div>
      </form>
    </div>
  );
}
