// Mostrada quando o usuário autenticado tenta uma área sem permissão. Tela limpa (sem menu).
export const dynamic = 'force-dynamic';

export default function SemAcesso() {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <span className="logo">TRUCKFORT</span>
        <h1>Acesso restrito</h1>
        <p className="ex">Você não tem permissão para esta área. Se precisar de acesso, fale com o administrador.</p>
        <a className="crm-btn" href="/comercial/clientes">Ir para Clientes e leads</a>
        <a className="crm-btn sec" href="/comercial/atendimento" style={{ marginTop: 8 }}>Ir para Atendimento</a>
      </div>
    </div>
  );
}
