import { redirect } from 'next/navigation';
import { entrar } from '@/lib/comercial/auth';

// Login do painel comercial. A senha vai por POST (formulário), nunca pela URL.
export const dynamic = 'force-dynamic';

type SP = { [k: string]: string | string[] | undefined };

async function login(formData: FormData) {
  'use server';
  const senha = String(formData.get('senha') ?? '');
  const ok = await entrar(senha);
  redirect(ok ? '/comercial' : '/comercial/entrar?erro=1');
}

export default async function Entrar({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const erro = (Array.isArray(sp.erro) ? sp.erro[0] : sp.erro) === '1';
  return (
    <>
      <h1>Painel comercial</h1>
      <p className="sub">Entre para ver as oportunidades.</p>
      <form action={login} className="login">
        <input type="password" name="senha" placeholder="Senha" autoFocus autoComplete="current-password" />
        <button type="submit">Entrar</button>
      </form>
      {erro ? <p className="erro">Senha incorreta.</p> : null}
    </>
  );
}
