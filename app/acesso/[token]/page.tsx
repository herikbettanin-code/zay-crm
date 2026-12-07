import { redirect } from 'next/navigation';
import { validarConvite, usarConvite } from '@/lib/comercial/acesso';

// Página do convite: o funcionário cria a própria senha (uso único). Identidade bordô.
export const dynamic = 'force-dynamic';

export default async function AcessoPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const info = await validarConvite(token).catch(() => null);

  if (!info) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <span className="logo">TRUCKFORT</span>
          <h1>Convite inválido</h1>
          <p className="ex">Este link de acesso é inválido, já foi usado ou expirou. Peça um novo link ao administrador.</p>
          <a className="crm-btn" href="/entrar" style={{ marginTop: 10 }}>Ir para o login</a>
        </div>
      </div>
    );
  }

  async function criar(formData: FormData) {
    'use server';
    const senha = String(formData.get('senha') ?? '');
    const conf = String(formData.get('conf') ?? '');
    if (senha !== conf) redirect(`/acesso/${token}?erro=dif`);
    const r = await usarConvite(token, senha);
    if (!r.ok) redirect(`/acesso/${token}?erro=1`);
    redirect('/entrar?ok=1');
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" action={criar}>
        <span className="logo">TRUCKFORT</span>
        <h1>Bem-vindo, {info.nome}</h1>
        <p className="ex">Crie sua senha de acesso. Seu login é <b>{info.login}</b>.</p>
        <label>Nova senha (mín. 6 caracteres)</label>
        <input name="senha" type="password" minLength={6} autoComplete="new-password" required />
        <label>Confirmar senha</label>
        <input name="conf" type="password" minLength={6} autoComplete="new-password" required />
        {sp.erro === 'dif' && <div className="err">As senhas não conferem.</div>}
        {sp.erro === '1' && <div className="err">Não foi possível criar a senha. O convite pode ter expirado.</div>}
        <button type="submit">Criar senha e ativar acesso</button>
      </form>
    </div>
  );
}
