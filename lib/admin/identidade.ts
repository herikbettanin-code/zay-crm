// Identificação do ADMIN na INFRAESTRUTURA. A separação admin↔comercial acontece AQUI,
// antes de qualquer processamento ou IA — não depende de prompt.
// ADMIN_WHATSAPP = número(s) autorizado(s), só dígitos, separados por vírgula.
// Segurança: o WhatsApp autentica o número do remetente; ainda assim o número SOZINHO
// nunca libera ações críticas — essas exigem confirmação/autenticação adicional (etapa de aprovações).

function digitos(s: string | null | undefined): string {
  return (s || '').replace(/\D/g, '');
}

/** Lista de números admin autorizados (dígitos), do env. */
export function numerosAdmin(): string[] {
  return (process.env.ADMIN_WHATSAPP || '')
    .split(',')
    .map(digitos)
    .filter((n: string) => n.length >= 11);
}

/** true só se o número bate com um admin autorizado (compara o nacional de 11 dígitos). */
export function ehAdmin(numero: string | null | undefined): boolean {
  const n = digitos(numero);
  if (n.length < 11) return false;
  const tail = n.slice(-11);
  return numerosAdmin().some((a) => a.slice(-11) === tail);
}

export function adminConfigurado(): boolean {
  return numerosAdmin().length > 0;
}
