import { redirect } from 'next/navigation';
import Link from 'next/link';
import { autenticado } from '@/lib/comercial/auth';
import { listarClientes } from '@/lib/comercial/clientes';
import Shell from '../_shell';
import Fone from '../Fone';

// Central de Clientes e leads (Fase 1). Só leitura. Telefone acessível direto na lista.
export const dynamic = 'force-dynamic';

export default async function ClientesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  if (!(await autenticado())) redirect('/comercial/entrar');
  const q = (await searchParams).q?.trim() ?? '';

  let clientes: Awaited<ReturnType<typeof listarClientes>> = [];
  let erro = '';
  try { clientes = await listarClientes(q); }
  catch { erro = 'Não consegui consultar o banco agora.'; }

  return (
    <Shell ativo="clientes" titulo="Clientes e leads">
      <form className="crm-busca" action="/comercial/clientes" method="get">
        <input name="q" defaultValue={q} placeholder="Buscar por nome, telefone, empresa ou cidade…" />
        <button type="submit">Buscar</button>
      </form>

      {erro ? <p className="crm-vazio">{erro}</p> : (
        <div className="crm-card">
          <p className="crm-muted" style={{ marginTop: 0 }}>
            {clientes.length} {clientes.length === 1 ? 'contato' : 'contatos'}{q ? ` para “${q}”` : ''}. Clique no nome para abrir a ficha.
          </p>
          {clientes.length === 0 ? <p className="crm-vazio">Nenhum contato encontrado.</p> : (
            <table className="crm-tab">
              <thead>
                <tr><th>Nome</th><th>Telefone</th><th>Empresa / cidade</th><th>Origem</th><th>Negócios</th><th>Último contato</th></tr>
              </thead>
              <tbody>
                {clientes.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link className="nome" href={`/comercial/clientes/${c.id}`}>{c.nome || 'Sem nome'}</Link>
                      {c.nao_contatar && <> <span className="crm-optout">não contatar</span></>}
                      {c.cargo && <div className="crm-muted">{c.cargo}</div>}
                    </td>
                    <td><Fone whatsapp={c.whatsapp} telefone={c.telefone} /></td>
                    <td>{c.empresa || '—'}<div className="crm-muted">{[c.cidade, c.estado].filter(Boolean).join(' · ') || ''}</div></td>
                    <td className="crm-muted">{c.origem || '—'}</td>
                    <td>{c.negocios_abertos > 0 ? <span className="crm-tagn">{c.negocios_abertos} aberto(s)</span> : <span className="crm-muted">—</span>}</td>
                    <td className="crm-muted">{c.ultimo_contato || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Shell>
  );
}
