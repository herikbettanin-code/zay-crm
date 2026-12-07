// Autonomia — envio de alertas/briefings para o DONO pelo WhatsApp.
// Reaproveita a instância COMERCIAL (truckfort-comercial), que já está conectada e testada,
// e entrega no número ADMINISTRATIVO do Herik (ADMIN_WHATSAPP). O antigo número/instância
// pessoal da ZAY (8447) foi perdido; ZAY_OWNER/EVOLUTION_INSTANCE_ZAY ficam só como override opcional.
import { enviarTexto, evoConfigured } from '@/lib/agente/evolution';

/** Número do dono para onde vão os avisos: 1º de ADMIN_WHATSAPP, com ZAY_OWNER como fallback. */
export function donoNumero(): string {
  const admin = (process.env.ADMIN_WHATSAPP || '')
    .split(',')
    .map((s: string) => s.replace(/\D/g, ''))
    .filter(Boolean)[0];
  if (admin) return admin;
  return (process.env.ZAY_OWNER || '').replace(/\D/g, '');
}

export function autonomiaConfigurada(): boolean {
  return evoConfigured() && !!donoNumero();
}

/** Manda um texto para o dono no WhatsApp (instância comercial → número administrativo). */
export async function enviarAoDono(texto: string): Promise<{ ok: boolean; status?: number; erro?: string }> {
  const numero = donoNumero();
  if (!evoConfigured() || !numero) {
    return { ok: false, erro: 'autonomia não configurada (EVOLUTION_URL/KEY/INSTANCE_COMERCIAL + ADMIN_WHATSAPP)' };
  }
  try {
    const r = await enviarTexto(numero, texto);
    const ok = r.status >= 200 && r.status < 300;
    return { ok, status: r.status, erro: ok ? undefined : `status ${r.status}` };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'falha no envio' };
  }
}
