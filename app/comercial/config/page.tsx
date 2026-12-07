import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { exigirAreaPagina, contexto, AREAS } from '@/lib/comercial/acesso';
import { listarUsuarios, criarUsuario, definirAreas, definirAtivo, gerarConvite, conviteAtivo, listarAcoes } from '@/lib/comercial/usuarios';
import CopiarLink from './CopiarLink';

// Administração de usuários e permissões do CRM. Somente administrador.
export const dynamic = 'force-dynamic';

const LABEL: Record<string, string> = {
  geral: 'Visão geral', funil: 'Funil', clientes: 'Clientes e leads', atendimento: 'Atendimento',
  tarefas: 'Tarefas', equipamentos: 'Equipamentos', cruzamentos: 'Cruzamentos', oportunidades: 'Oportunidades',
  marketing: 'Marketing', desempenho: 'Desempenho', auditoria: 'Auditoria', config: 'Configurações',
};

async function baseUrl(): Promise<string> {
  const h = await headers();
  const host = h.get('host') ?? '';
  const proto = (h.get('x-forwarded-proto') ?? 'https').split(',')[0].trim();
  return `${proto}://${host}`;
}

export default async function ConfigPage() {
  await exigirAreaPagina('config');
  const [usuarios, acoes, base] = await Promise.all([listarUsuarios(), listarAcoes(60), baseUrl()]);

  async function acaoCriar(formData: FormData) {
    'use server';
    if (!(await contexto())?.admin) return;
    const nome = String(formData.get('nome') ?? '').trim();
    const login = String(formData.get('login') ?? '').trim();
    const areas = AREAS.filter((a) => formData.get(`area_${a}`) === 'on');
    if (!nome || !login || !areas.length) return;
    await criarUsuario(nome, login, areas);
    revalidatePath('/comercial/config');
  }
  async function acaoAreas(formData: FormData) {
    'use server';
    if (!(await contexto())?.admin) return;
    const id = Number(formData.get('id'));
    const areas = AREAS.filter((a) => formData.get(`area_${a}`) === 'on');
    if (id) await definirAreas(id, areas);
    revalidatePath('/comercial/config');
  }
  async function acaoAtivo(formData: FormData) {
    'use server';
    if (!(await contexto())?.admin) return;
    const id = Number(formData.get('id'));
    const ativo = String(formData.get('ativo')) === '1';
    if (id) await definirAtivo(id, ativo);
    revalidatePath('/comercial/config');
  }
  async function acaoConvite(formData: FormData) {
    'use server';
    if (!(await contexto())?.admin) return;
    const id = Number(formData.get('id'));
    if (id) await gerarConvite(id);
    revalidatePath('/comercial/config');
  }

  const linksConvite: Record<number, string | null> = {};
  for (const u of usuarios) if (!u.admin) linksConvite[u.id] = await conviteAtivo(u.id);

  return (
    <>
      <header className="crm-head"><h1>Configurações — usuários e permissões</h1></header>

      {/* NOVO USUÁRIO */}
      <div className="crm-card">
        <p className="crm-sec">Novo usuário</p>
        <form action={acaoCriar}>
          <div className="crm-grid2">
            <div><label className="crm-muted">Nome</label><input name="nome" className="crm-busca" style={{ width: '100%' }} placeholder="Nome do funcionário" required /></div>
            <div><label className="crm-muted">Login</label><input name="login" style={{ width: '100%', padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 9 }} placeholder="ex.: joao" required /></div>
          </div>
          <p className="crm-muted" style={{ marginTop: 12 }}>Áreas liberadas</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {AREAS.filter((a) => a !== 'config').map((a) => (
              <label key={a} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                <input type="checkbox" name={`area_${a}`} defaultChecked={a === 'clientes' || a === 'atendimento'} /> {LABEL[a]}
              </label>
            ))}
          </div>
          <button className="crm-btn" type="submit" style={{ marginTop: 14 }}>Criar usuário e gerar convite</button>
        </form>
      </div>

      {/* USUÁRIOS */}
      <div className="crm-card">
        <p className="crm-sec">Usuários ({usuarios.length})</p>
        <table className="crm-tab">
          <thead><tr><th>Nome / login</th><th>Áreas</th><th>Status</th><th>Convite</th></tr></thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id}>
                <td><b>{u.nome}</b><div className="crm-muted">{u.login}{u.admin ? ' · admin' : ''}</div></td>
                <td style={{ minWidth: 260 }}>
                  {u.admin ? <span className="crm-muted">todas as áreas</span> : (
                    <form action={acaoAreas}>
                      <input type="hidden" name="id" value={u.id} />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {AREAS.filter((a) => a !== 'config').map((a) => (
                          <label key={a} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                            <input type="checkbox" name={`area_${a}`} defaultChecked={u.areas.includes(a)} /> {LABEL[a]}
                          </label>
                        ))}
                      </div>
                      <button className="crm-btn sec" type="submit" style={{ marginTop: 8, fontSize: 12 }}>Salvar áreas</button>
                    </form>
                  )}
                </td>
                <td>
                  {u.admin ? <span className="crm-tagn">admin</span> : (
                    <>
                      <div>{u.ativo ? <span className="crm-tagn">ativo</span> : <span className="crm-optout">inativo</span>}{!u.tem_senha && <div className="crm-muted">sem senha</div>}</div>
                      <form action={acaoAtivo}>
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="ativo" value={u.ativo ? '0' : '1'} />
                        <button className="crm-btn sec" type="submit" style={{ marginTop: 6, fontSize: 12 }}>{u.ativo ? 'Desativar' : 'Ativar'}</button>
                      </form>
                    </>
                  )}
                </td>
                <td style={{ minWidth: 240 }}>
                  {u.admin ? '—' : linksConvite[u.id]
                    ? <CopiarLink url={`${base}/acesso/${linksConvite[u.id]}`} />
                    : (
                      <form action={acaoConvite}>
                        <input type="hidden" name="id" value={u.id} />
                        <button className="crm-btn sec" type="submit" style={{ fontSize: 12 }}>Gerar novo convite</button>
                      </form>
                    )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* HISTÓRICO DE AÇÕES */}
      <div className="crm-card">
        <p className="crm-sec">Histórico de ações ({acoes.length})</p>
        {acoes.length === 0 ? <p className="crm-vazio">Sem registros ainda.</p> : (
          <table className="crm-tab">
            <thead><tr><th>Quando</th><th>Usuário</th><th>Ação</th><th>Detalhe</th></tr></thead>
            <tbody>{acoes.map((a, i) => (
              <tr key={i}><td className="crm-muted">{a.data}</td><td>{a.usuario ?? '—'}</td><td>{a.acao}</td><td className="crm-muted">{a.detalhe ?? ''}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}
