import { redirect } from 'next/navigation';
import { entrar } from '@/lib/comercial/auth';

// Login do site. A senha vai por POST (formulário), nunca pela URL.
// Depois de entrar, o cookie de sessão vale no site inteiro por 30 dias.
export const dynamic = 'force-dynamic';

type SP = { [k: string]: string | string[] | undefined };
const um = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? '' : v ?? '');

// Só aceita destino interno (começa com "/" e não com "//"); senão, vai pro funil.
function destinoSeguro(n: string): string {
  return n.startsWith('/') && !n.startsWith('//') ? n : '/';
}

async function login(formData: FormData) {
  'use server';
  const senha = String(formData.get('senha') ?? '');
  const next = destinoSeguro(String(formData.get('next') ?? '/'));
  const ok = await entrar(senha);
  redirect(ok ? next : `/comercial/entrar?erro=1&next=${encodeURIComponent(next)}`);
}

export default async function Entrar({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const erro = um(sp.erro) === '1';
  const next = destinoSeguro(um(sp.next) || '/');
  return (
    <>
      <h1>CRM Truckfort</h1>
      <p className="sub">Entre para acessar o funil, o comercial e o marketing.</p>
      <form action={login} className="login">
        <input type="hidden" name="next" value={next} />
        <input type="password" name="senha" placeholder="Senha" autoFocus autoComplete="current-password" />
        <button type="submit">Entrar</button>
      </form>
      {erro ? <p className="erro">Senha incorreta.</p> : null}
    </>
  );
}
