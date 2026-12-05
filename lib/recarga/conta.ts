// Seleção da conta de anúncios para a recarga. Não faz chamada externa: recebe a
// lista de contas (já obtida pela leitura da Meta) e escolhe/filtra, de forma
// transparente. Em caso de ambiguidade, NÃO adivinha — marca para o Herik confirmar.

export interface ContaAnuncio {
  id: string;            // só dígitos ou act_<digitos>
  nome: string;
  business?: string | null;
  moeda?: string | null;
  status?: string | null;
}

export interface ResolucaoConta {
  escolhida: ContaAnuncio | null;  // definida só quando há 1 candidata clara
  candidatas: ContaAnuncio[];      // todas as que batem com a dica
  ambigua: boolean;                // true => precisa o Herik escolher
  motivo: string;
}

const soDigitos = (id: string) => (id || '').replace(/^act_/i, '').trim();

/** act_<digitos> padronizado, como a Graph API espera. */
export function comPrefixo(id: string): string {
  const d = soDigitos(id);
  return d ? `act_${d}` : '';
}

function norm(s: string | null | undefined): string {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Escolhe a conta pela dica do comando (ex.: "truckfort", "principal", "02").
 * Regras: casa por business e por nome; se sobrar mais de uma, é ambígua (confirmar).
 * `preferida` (ex.: META_AD_ACCOUNT do painel) desempata quando está entre as candidatas.
 */
export function resolverConta(contas: ContaAnuncio[], dica?: string, preferida?: string): ResolucaoConta {
  const lista = Array.isArray(contas) ? contas : [];
  const d = norm(dica);
  const termos = d ? d.split(/\s+/).filter(Boolean) : [];

  let candidatas = lista;
  if (termos.length) {
    candidatas = lista.filter((c) => {
      const alvo = `${norm(c.nome)} ${norm(c.business)}`;
      return termos.every((t) => alvo.includes(t));
    });
  }

  // desempate pela conta preferida (a que o painel já usa), se estiver entre as candidatas
  const prefDig = soDigitos(preferida || '');
  if (prefDig) {
    const pref = candidatas.find((c) => soDigitos(c.id) === prefDig);
    if (pref) return { escolhida: pref, candidatas, ambigua: false, motivo: 'conta preferida do painel' };
  }

  if (candidatas.length === 1) {
    return { escolhida: candidatas[0], candidatas, ambigua: false, motivo: dica ? `única que casa com "${dica}"` : 'única conta' };
  }
  if (candidatas.length === 0) {
    return { escolhida: null, candidatas: [], ambigua: true, motivo: dica ? `nenhuma conta casa com "${dica}"` : 'sem contas' };
  }
  return { escolhida: null, candidatas, ambigua: true, motivo: `${candidatas.length} contas possíveis — confirmar com o Herik` };
}
