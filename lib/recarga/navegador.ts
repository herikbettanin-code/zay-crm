// Conexão com o NAVEGADOR AUTENTICADO da Meta (worker isolado na VPS), via CDP.
// O worker expõe o Chrome DevTools Protocol na porta 9222 (só na rede interna — sem acesso externo).
// IMPORTANTE: o Chrome rejeita o CDP quando o cabeçalho Host é um NOME (proteção anti DNS-rebinding);
// só aceita IP ou localhost. Como o crm-web está em outro container, resolvemos o IP do worker e
// conectamos por IP. Nada de senha/credencial aqui: a sessão da Meta já está logada no worker.

import { chromium, type Browser, type BrowserContext } from 'playwright-core';
import { lookup } from 'node:dns/promises';

// tasks.<serviço> resolve o IP REAL do container (não o VIP do Swarm, que não expõe a 9223).
// A 9223 é o encaminhador TCP do worker (0.0.0.0:9223 → 127.0.0.1:9222), pois o CDP do Chrome
// só escuta em localhost. O cabeçalho Host precisa ser IP (o CDP rejeita nomes) — por isso resolvemos.
const HOST = (process.env.PIX_WORKER_HOST || 'tasks.rdtruck_pix-worker').trim();
const PORT = (process.env.PIX_WORKER_CDP_PORT || '9223').trim();
const IP_FIXO = (process.env.PIX_WORKER_IP || '').trim(); // opcional: trava o IP se o DNS falhar

const ehIp = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s);

/** Endpoint CDP por IP (o Host precisa ser IP, nunca o nome do serviço). */
async function endpointCdp(): Promise<string> {
  if (IP_FIXO) return `http://${IP_FIXO}:${PORT}`;
  if (ehIp(HOST)) return `http://${HOST}:${PORT}`;
  const { address } = await lookup(HOST, { family: 4 });
  return `http://${address}:${PORT}`;
}

export interface Conexao {
  browser: Browser;
  context: BrowserContext;
  /** Fecha só a conexão CDP — NUNCA fecha o navegador do worker (a sessão precisa continuar viva). */
  encerrar: () => Promise<void>;
}

/**
 * Conecta ao navegador já logado do worker e devolve o contexto existente (com os cookies da Meta).
 * Reaproveita a sessão autenticada — não abre navegador novo, não faz login.
 */
export async function conectarNavegador(timeoutMs = 15000): Promise<Conexao> {
  const ep = await endpointCdp();
  const browser = await chromium.connectOverCDP(ep, { timeout: timeoutMs });
  // connectOverCDP expõe o contexto REAL do worker (com a sessão logada) como contexts()[0].
  const context = browser.contexts()[0];
  if (!context) {
    await browser.close().catch(() => {});
    throw new Error('Navegador do worker sem contexto ativo — a sessão pode ter caído.');
  }
  return {
    browser,
    context,
    encerrar: async () => {
      // browser.close() aqui só DESCONECTA o CDP (não encerra o Chrome remoto).
      await browser.close().catch(() => {});
    },
  };
}

export const infoConexao = () => ({ host: HOST, porta: PORT, ipFixo: IP_FIXO || null });
