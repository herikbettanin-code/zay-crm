import { redirect } from 'next/navigation';
import { autenticado } from '@/lib/comercial/auth';
import {
  contagens, itensPorOrigem, itensComOrigem, duplicados, pacotesVsBanco, oportunidadesAM, notificacoesResumo,
} from '@/lib/comercial/auditoria';

// Auditoria do banco comercial — SÓ LEITURA. Nada é apagado aqui.
// Mostra a ORIGEM de cada registro para o dono decidir o que é real x teste, antes de qualquer limpeza.
export const dynamic = 'force-dynamic';

type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));
const brl = (v: unknown) => (v == null || v === '' ? '—' : (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

export default async function AuditoriaPage() {
  if (!(await autenticado())) redirect('/comercial/entrar');

  let erro = '';
  let cont: Row[] = [], porOrigem: Row[] = [], itens: Row[] = [], pac: Row[] = [], opp: Row[] = [], notif: Row[] = [];
  let dup: { empresasWa: Row[]; contatosWa: Row[]; itensIguais: Row[]; anunciosIguais: Row[] } = { empresasWa: [], contatosWa: [], itensIguais: [], anunciosIguais: [] };
  try {
    [cont, porOrigem, itens, dup, pac, opp, notif] = await Promise.all([
      contagens(), itensPorOrigem(), itensComOrigem(), duplicados(), pacotesVsBanco(), oportunidadesAM(), notificacoesResumo(),
    ]) as [Row[], Row[], Row[], typeof dup, Row[], Row[], Row[]];
  } catch {
    erro = 'Não consegui ler o banco. Confira o DATABASE_URL.';
  }
  if (erro) return (<><h1>Auditoria do banco comercial</h1><p className="erro">{erro}</p></>);

  const suspeitos = itens.filter((r) => r.suspeita);

  return (
    <>
      <h1>Auditoria do banco comercial</h1>
      <p className="sub">Somente leitura. Nada é apagado aqui. Mostra a origem de cada registro para você decidir antes de qualquer limpeza (com backup).</p>

      <div className="bloco">
        <h2>Contagem por tabela</h2>
        <table><thead><tr><th>Tabela</th><th>Registros</th></tr></thead>
          <tbody>{cont.map((r, i) => <tr key={i}><td>{s(r.tabela)}</td><td><b>{s(r.total)}</b></td></tr>)}</tbody>
        </table>
      </div>

      <div className="bloco">
        <h2>Integração Agency Machine — pacotes × banco</h2>
        <p className="nota">Confirma que os itens de cada pacote (ledger) existem no banco. “registrados” = ids que o pacote cadastrou; “presentes” = quantos ainda existem.</p>
        {pac.length === 0 ? <p className="vazio">Nenhum pacote registrado.</p> : (
          <table><thead><tr><th>Pacote</th><th>Tipo</th><th>Status</th><th>Itens</th><th>Registrados</th><th>Presentes</th><th>Recebido</th></tr></thead>
            <tbody>{pac.map((r, i) => (
              <tr key={i} className={Number(r.ids_registrados) !== Number(r.ids_presentes) ? 'warn-row' : ''}>
                <td>{s(r.id)}</td><td>{s(r.tipo)}</td><td>{s(r.status)}</td><td>{s(r.itens)}</td>
                <td>{s(r.ids_registrados)}</td><td><b>{s(r.ids_presentes)}</b></td><td className="muted">{s(r.recebido_em)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="bloco">
        <h2>Oportunidades do Agency Machine (fonte, link, verificação, preço, custos, margem)</h2>
        <p className="nota">Toda estimativa é <b>hipótese</b>. Anúncio fora do ar (status ≠ ativo) deve sair da lista de disponíveis, preservando o histórico.</p>
        {opp.length === 0 ? <p className="vazio">Nenhuma oportunidade do AM.</p> : (
          <table><thead><tr><th>Categoria</th><th>Fonte</th><th>Status anúncio</th><th>Verificado em</th><th>Preço anunciado</th><th>Revenda (est.)</th><th>Reforma (est.)</th><th>Margem (est.)</th><th>Natureza</th><th>Link</th></tr></thead>
            <tbody>{opp.map((r, i) => (
              <tr key={i} className={String(r.anuncio_status) !== 'ativo' ? 'warn-row' : ''}>
                <td>{s(r.categoria)}</td><td>{s(r.fonte)}</td>
                <td>{String(r.anuncio_status) === 'ativo' ? 'ativo' : <span className="warn-txt">{s(r.anuncio_status)}</span>}</td>
                <td className="muted">{s(r.verificado_em)}</td>
                <td>{brl(r.preco_anunciado)}</td>
                <td>{brl(r.revenda_min)}–{brl(r.revenda_max)}</td>
                <td>{brl(r.custo_reforma)}</td>
                <td>{brl(r.margem_min)}–{brl(r.margem_max)}</td>
                <td><span className="badge warn">{s(r.natureza)}</span></td>
                <td>{r.link ? <a href={String(r.link)} target="_blank" rel="noreferrer">abrir</a> : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="bloco">
        <h2>Itens por origem</h2>
        <table><thead><tr><th>Origem</th><th>Criado por</th><th>Verificado</th><th>Total</th></tr></thead>
          <tbody>{porOrigem.map((r, i) => <tr key={i}><td>{s(r.origem)}</td><td>{s(r.criado_por)}</td><td>{r.verificado ? 'sim' : 'não'}</td><td><b>{s(r.total)}</b></td></tr>)}</tbody>
        </table>
      </div>

      <div className="bloco">
        <h2>Possíveis registros de teste ({suspeitos.length})</h2>
        <p className="nota">Marcado só pela palavra encontrada — <b>não</b> é recomendação de exclusão. Decida pela <b>origem</b> e por “tem negócio”. Nada é apagado sem sua aprovação e backup.</p>
        {suspeitos.length === 0 ? <p className="vazio">Nenhum registro com padrão de teste encontrado.</p> : (
          <table><thead><tr><th>#</th><th>Papel</th><th>Categoria</th><th>Empresa</th><th>Contato</th><th>Origem</th><th>Criado por</th><th>Tem negócio</th><th>Suspeita</th></tr></thead>
            <tbody>{suspeitos.map((r, i) => (
              <tr key={i} className="warn-row"><td>{s(r.id)}</td><td>{s(r.papel)}</td><td>{s(r.categoria)}</td><td>{s(r.empresa)}</td><td>{s(r.contato)}</td><td>{s(r.origem)}</td><td>{s(r.criado_por)}</td><td>{r.tem_negocio ? 'sim' : 'não'}</td><td className="warn-txt">{s(r.suspeita)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="bloco">
        <h2>Duplicados</h2>
        {dup.empresasWa.length === 0 && dup.contatosWa.length === 0 && dup.itensIguais.length === 0 && dup.anunciosIguais.length === 0
          ? <p className="vazio">Nenhum duplicado encontrado.</p>
          : (
            <>
              {dup.contatosWa.length > 0 && <><h3>Contatos com o mesmo WhatsApp</h3><ul className="lista">{dup.contatosWa.map((r, i) => <li key={i}>{s(r.whatsapp)} — {s(r.n)}× (ids {String(r.ids)})</li>)}</ul></>}
              {dup.empresasWa.length > 0 && <><h3>Empresas com o mesmo WhatsApp</h3><ul className="lista">{dup.empresasWa.map((r, i) => <li key={i}>{s(r.whatsapp)} — {s(r.n)}× (ids {String(r.ids)})</li>)}</ul></>}
              {dup.itensIguais.length > 0 && <><h3>Itens de demanda iguais (papel/categoria/medida/UF)</h3><ul className="lista">{dup.itensIguais.map((r, i) => <li key={i}>{s(r.papel)} · {s(r.categoria)} · {s(r.comprimento_m)}m · {s(r.regiao_uf)} — {s(r.n)}× (ids {String(r.ids)})</li>)}</ul></>}
              {dup.anunciosIguais.length > 0 && <><h3>Oportunidades do mesmo anúncio (id_anuncio)</h3><ul className="lista">{dup.anunciosIguais.map((r, i) => <li key={i}>anúncio {s(r.id_anuncio)} — {s(r.n)}× (ids {String(r.ids)})</li>)}</ul></>}
            </>
          )}
      </div>

      <div className="bloco">
        <h2>Notificações por status</h2>
        {notif.length === 0 ? <p className="vazio">Nenhuma notificação.</p> : (
          <table><thead><tr><th>Categoria</th><th>Status</th><th>Total</th></tr></thead>
            <tbody>{notif.map((r, i) => <tr key={i}><td>{s(r.categoria)}</td><td>{s(r.status)}</td><td><b>{s(r.total)}</b></td></tr>)}</tbody>
          </table>
        )}
      </div>

      <style>{`.warn-row{background:#fff7ed}.warn-txt{color:#b45309}.badge.warn{background:#fef3c7;color:#92400e;padding:1px 7px;border-radius:999px;font-size:12px}.nota{color:#6b7280;font-size:13px;margin:.2rem 0 .6rem}`}</style>
    </>
  );
}
