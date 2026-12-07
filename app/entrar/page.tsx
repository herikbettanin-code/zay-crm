import { redirect } from 'next/navigation';
import { entrarUsuario } from '@/lib/comercial/acesso';
import { entrar as entrarAdmin } from '@/lib/comercial/auth';

// Login do CRM Truckfort. Funcionários entram com login + senha; o administrador pode
// entrar só com a senha-mestra (campo login em branco). Identidade bordô.
export const dynamic = 'force-dynamic';

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ erro?: string; next?: string; ok?: string }> }) {
  const sp = await searchParams;
  const next = sp.next ?? '';

  async function acao(formData: FormData) {
    'use server';
    const login = String(formData.get('login') ?? '').trim();
    const senha = String(formData.get('senha') ?? '');
    const prox = String(formData.get('next') ?? '').trim();
    const q = prox ? `&next=${encodeURIComponent(prox)}` : '';
    if (login) {
      const r = await entrarUsuario(login, senha);
      if (!r.ok) redirect(`/entrar?erro=1${q}`);
      redirect(prox || '/comercial/clientes');
    } else {
      const ok = await entrarAdmin(senha);
      if (!ok) redirect(`/entrar?erro=1${q}`);
      redirect(prox || '/comercial');
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" action={acao}>
        <span className="logo">TRUCKFORT</span>
        <h1>Entrar no CRM</h1>
        <p className="ex">Funcionário: use seu login e senha. Administrador: deixe o login em branco e use a senha-mestra.</p>
        {sp.ok && <div className="err" style={{ color: '#1b7a3d', background: '#eaf6ee', borderColor: '#bfe3c8' }}>Senha criada! Agora é só entrar.</div>}
        <input type="hidden" name="next" value={next} />
        <label>Login (funcionário)</label>
        <input name="login" autoComplete="username" placeholder="ex.: henrique" />
        <label>Senha</label>
        <input name="senha" type="password" autoComplete="current-password" required />
        {sp.erro && <div className="err">Login ou senha inválidos.</div>}
        <button type="submit">Entrar</button>
      </form>
    </div>
  );
}
