// Geração do Pix de recarga da Meta, no navegador JÁ LOGADO do worker (via CDP).
// Segue o runbook RECARGA-PIX.md: abrir faturamento oficial → escolher PIX → informar o valor →
// PARAR na tela do código → extrair o Copia e Cola (gancho em clipboard.writeText) → validar.
//
// TRAVAS DE SEGURANÇA (nunca caem):
// - NUNCA paga, confirma pagamento, salva cartão ou toca em campanha/orçamento.
// - Só clica em botões de uma ALLOWLIST (adicionar fundos, pix, avançar, copiar código).
//   Qualquer botão de pagamento/confirmação é BLOQUEADO — se o avanço só for possível por ele, ABORTA.
// - Só avança para gerar o código DEPOIS de confirmar que PIX está selecionado (o cartão vem por padrão).
// - Se a tela divergir do esperado, PARA e devolve erro + screenshot — nunca adivinha.

import type { Page } from 'playwright-core';
import { conectarNavegador } from './navegador';
import { comPrefixo } from './conta';
import { validarPix, type PixValidado } from './pix-emv';

const BUSINESS_ID = (process.env.META_BUSINESS_ID || '441857743486948').trim();
const CONTA_PADRAO = (process.env.META_AD_ACCOUNT || 'act_518027682806958').trim();

export interface ResultadoPix {
  ok: boolean;
  codigo: string | null;           // Pix Copia e Cola (quando ok)
  valor: number;                   // valor pedido (R$)
  validado: PixValidado | null;    // saída do validarPix
  beneficiario: string | null;     // conferência (deve ser Facebook/Meta/EBANX)
  validade: string | null;         // validade mostrada na tela, se houver
  conta: string;                   // conta usada (act_...)
  erro: string | null;             // motivo quando !ok
  etapa: string;                   // última etapa alcançada (para diagnóstico)
  screenshotB64?: string | null;   // screenshot (base64) em caso de erro/diagnóstico
}

const soDigitos = (id: string) => id.replace(/^act_/i, '').replace(/\D/g, '');

// Rótulos que NUNCA podem ser clicados (pagamento/confirmação de débito).
const BLOQUEADOS = /(pagar|confirmar\s*pagamento|finalizar\s*compra|concluir\s*pagamento|pay\s*now|place\s*order)/i;

async function screenshot(page: Page): Promise<string | null> {
  try { return (await page.screenshot({ type: 'jpeg', quality: 50, fullPage: false })).toString('base64'); }
  catch { return null; }
}

/** Clica um botão por texto, SÓ se o texto não for de pagamento. Devolve true se clicou. */
async function clicarBotao(page: Page, re: RegExp, timeout = 12000): Promise<boolean> {
  if (BLOQUEADOS.test(re.source)) return false; // trava dura: jamais um botão de pagamento
  const alvo = page.getByRole('button', { name: re }).first();
  try {
    await alvo.waitFor({ state: 'visible', timeout });
    const txt = (await alvo.textContent({ timeout: 1000 }).catch(() => '')) || '';
    if (BLOQUEADOS.test(txt)) return false; // o texto real é de pagamento → não clica
    await alvo.click({ timeout: 4000 });
    return true;
  } catch { return false; }
}

/** Instala o gancho que captura o texto passado a clipboard.writeText (o código Pix). */
async function instalarGanchoClipboard(page: Page) {
  // Casts via `any` de propósito: o corpo roda no navegador; evitamos fricção de tipos do DOM.
  await page.addInitScript(() => {
    try {
      const w = window as unknown as Record<string, unknown>;
      w.__pixCopiado = null;
      const nav = navigator as unknown as { clipboard?: { writeText?: (t: string) => Promise<void> } };
      if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        const orig = nav.clipboard.writeText.bind(nav.clipboard);
        nav.clipboard.writeText = async (t: string) => {
          try { w.__pixCopiado = t; } catch { /* ignore */ }
          try { return await orig(t); } catch { return; }
        };
      }
      // Fallback: alguns fluxos usam execCommand('copy') sobre uma seleção/textarea.
      const d = document as unknown as { execCommand: (c: string, ...r: unknown[]) => boolean; activeElement: unknown };
      const origExec = d.execCommand.bind(document);
      d.execCommand = (cmd: string, ...rest: unknown[]) => {
        if (String(cmd).toLowerCase() === 'copy') {
          try {
            const el = d.activeElement as { value?: string } | null;
            const sel = (el && typeof el.value === 'string' && el.value) ? el.value : (window.getSelection?.()?.toString() || '');
            if (sel) w.__pixCopiado = sel;
          } catch { /* ignore */ }
        }
        return origExec(cmd, ...rest);
      };
    } catch { /* ignore */ }
  });
}

async function lerCodigoCapturado(page: Page): Promise<string | null> {
  try {
    const v = await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      return (typeof w.__pixCopiado === 'string' ? w.__pixCopiado : null);
    });
    return (typeof v === 'string' && v.trim()) ? v.trim() : null;
  } catch { return null; }
}

/** Lê validade/beneficiário visíveis na tela (texto), sem depender de seletor exato. */
async function lerContextoTela(page: Page): Promise<{ validade: string | null; beneficiario: string | null }> {
  try {
    const txt = (await page.evaluate(() => document.body.innerText || '')).slice(0, 8000);
    const validade = txt.match(/(v[áa]lid[oa][^\n]{0,40}|expira[^\n]{0,40}|vencimento[^\n]{0,40})/i)?.[0]?.trim() || null;
    const beneficiario = /facebook|meta|ebanx/i.test(txt)
      ? (txt.match(/(facebook servi[çc]os online|meta platforms[^\n]{0,30}|ebanx[^\n]{0,30})/i)?.[0]?.trim() || 'Facebook/Meta/EBANX (na tela)')
      : null;
    return { validade, beneficiario };
  } catch { return { validade: null, beneficiario: null }; }
}

/**
 * Gera o Pix de recarga. NÃO paga — só prepara e entrega o Copia e Cola validado.
 * @param valor  valor em reais (ex.: 300)
 * @param opts.contaId  conta act_... (padrão: META_AD_ACCOUNT / TRUCKFORT-Principal)
 */
export async function gerarPixMeta(
  valor: number,
  opts: { contaId?: string } = {},
): Promise<ResultadoPix> {
  const conta = comPrefixo(opts.contaId || CONTA_PADRAO);
  const base: ResultadoPix = {
    ok: false, codigo: null, valor, validado: null, beneficiario: null,
    validade: null, conta, erro: null, etapa: 'início',
  };
  if (!(valor > 0) || valor > 100000) return { ...base, erro: `Valor inválido: R$ ${valor}.` };

  let conexao: Awaited<ReturnType<typeof conectarNavegador>> | null = null;
  let page: Page | null = null;
  try {
    conexao = await conectarNavegador();
    base.etapa = 'navegador conectado';
    page = await conexao.context.newPage();
    await instalarGanchoClipboard(page);

    // 1) Abrir o faturamento OFICIAL da conta (página real da Meta).
    const url = `https://business.facebook.com/latest/billing_hub/accounts/details/?payment_account_id=${soDigitos(conta)}&business_id=${BUSINESS_ID}&nav_ref=zay_recarga`;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(3500);
    base.etapa = 'faturamento aberto';

    // Sessão caiu? (voltou para login)
    if (/login|checkpoint|two_step/i.test(page.url())) {
      return { ...base, erro: 'A sessão da Meta não está ativa (caiu para login). Preciso de nova autenticação.', screenshotB64: await screenshot(page) };
    }

    // 2) Adicionar fundos.
    if (!(await clicarBotao(page, /adicionar fundos|adicionar dinheiro|add (funds|money)/i))) {
      return { ...base, etapa: 'adicionar fundos', erro: 'Não encontrei o botão "Adicionar fundos" (a tela da Meta pode ter mudado).', screenshotB64: await screenshot(page) };
    }
    await page.waitForTimeout(2500);

    // 3) Selecionar PIX (o cartão vem selecionado por padrão — isto é obrigatório).
    const pixOpt = page.getByText(/\bpix\b/i).first();
    try { await pixOpt.waitFor({ state: 'visible', timeout: 10000 }); await pixOpt.click({ timeout: 4000 }); }
    catch {
      return { ...base, etapa: 'selecionar pix', erro: 'Não encontrei a opção PIX no diálogo. Abortei para não arriscar o cartão.', screenshotB64: await screenshot(page) };
    }
    await page.waitForTimeout(1500);

    // 4) Informar o valor.
    const campoValor = page.getByRole('textbox').first();
    try {
      await campoValor.waitFor({ state: 'visible', timeout: 8000 });
      await campoValor.fill(String(Math.round(valor)));
    } catch {
      return { ...base, etapa: 'informar valor', erro: 'Não encontrei o campo de valor.', screenshotB64: await screenshot(page) };
    }
    await page.waitForTimeout(1200);

    // 4b) TRAVA: confirmar que PIX está realmente selecionado antes de avançar.
    const pixAtivo = await page.evaluate(() => {
      const t = (document.body.innerText || '').toLowerCase();
      const temPix = t.includes('pix');
      // indícios de cartão como método ativo
      const cartaoAtivo = /final \d{4}|termina em \d{4}|cart[ãa]o de cr[ée]dito selecionado/i.test(document.body.innerText || '');
      return temPix && !cartaoAtivo;
    }).catch(() => false);
    if (!pixAtivo) {
      return { ...base, etapa: 'confirmar pix', erro: 'Não consegui confirmar que PIX está selecionado (cartão pode estar ativo). Abortei por segurança — conclua manualmente.', screenshotB64: await screenshot(page) };
    }

    // 5) Avançar para GERAR o código (nunca "Pagar/Confirmar pagamento").
    if (!(await clicarBotao(page, /avan[çc]ar|continuar|revisar|gerar.*pix|adicionar fundos/i))) {
      return { ...base, etapa: 'avançar', erro: 'Não encontrei um botão seguro para gerar o código (sem ser de pagamento). Parei aqui.', screenshotB64: await screenshot(page) };
    }
    await page.waitForTimeout(4000);
    base.etapa = 'tela do código';

    // 6) Copiar o código — o gancho captura o texto do clipboard.
    await clicarBotao(page, /copiar c[óo]digo|copiar|copy code|copiar pix/i, 12000);
    await page.waitForTimeout(1200);
    let codigo = await lerCodigoCapturado(page);

    // Se o botão não disparou writeText, tenta de novo após pequena espera.
    if (!codigo) { await page.waitForTimeout(2000); codigo = await lerCodigoCapturado(page); }

    if (!codigo) {
      return { ...base, etapa: 'copiar código', erro: 'Cheguei na tela do código mas não capturei o Copia e Cola. O QR oficial segue na tela da Meta.', screenshotB64: await screenshot(page) };
    }

    // 7) Validar (CRC/moeda/valor/beneficiário).
    const validado = validarPix(codigo, valor);
    const ctx = await lerContextoTela(page);

    if (!validado.valido) {
      return { ...base, etapa: 'validação', codigo, validado, beneficiario: ctx.beneficiario, validade: ctx.validade, erro: `Código gerado mas inválido na verificação: ${validado.problemas.join(' ')}`, screenshotB64: await screenshot(page) };
    }

    return {
      ok: true, codigo, valor, validado,
      beneficiario: validado.beneficiario || ctx.beneficiario,
      validade: ctx.validade, conta, erro: null, etapa: 'concluído',
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ...base, erro: `Falha ao gerar o Pix: ${msg}`, screenshotB64: page ? await screenshot(page) : null };
  } finally {
    try { if (page) await page.close(); } catch { /* ignore */ }
    try { if (conexao) await conexao.encerrar(); } catch { /* ignore */ }
  }
}
