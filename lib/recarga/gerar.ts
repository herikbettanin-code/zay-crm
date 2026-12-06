// Geração do Pix de recarga da Meta, no navegador JÁ LOGADO do worker (via CDP).
// Segue o runbook RECARGA-PIX.md: abrir faturamento oficial → escolher PIX → informar o valor →
// PARAR na tela do código → extrair o Copia e Cola (gancho em clipboard.writeText) → validar.
//
// TRAVAS DE SEGURANÇA (nunca caem):
// - NUNCA paga, confirma pagamento, salva cartão ou toca em campanha/orçamento.
// - Só clica em botões de uma ALLOWLIST. Qualquer botão de pagamento/confirmação é BLOQUEADO.
// - Só avança para gerar o código DEPOIS de confirmar que PIX está selecionado (o cartão vem por padrão).
// - Se a tela divergir, PARA e devolve erro + diagnóstico (rótulos na tela) — nunca adivinha.

import type { Page } from 'playwright-core';
import { conectarNavegador } from './navegador';
import { comPrefixo } from './conta';
import { validarPix, type PixValidado } from './pix-emv';

const BUSINESS_ID = (process.env.META_BUSINESS_ID || '441857743486948').trim();
const CONTA_PADRAO = (process.env.META_AD_ACCOUNT || 'act_518027682806958').trim();

export interface ResultadoPix {
  ok: boolean;
  codigo: string | null;
  valor: number;
  validado: PixValidado | null;
  beneficiario: string | null;
  validade: string | null;
  conta: string;
  erro: string | null;
  etapa: string;
  diagnostico?: string[];          // rótulos visíveis na tela (p/ ajustar seletores quando falha)
  screenshotB64?: string | null;
}

const soDigitos = (id: string) => id.replace(/^act_/i, '').replace(/\D/g, '');

// Rótulos que NUNCA podem ser clicados (pagamento/confirmação de débito).
const BLOQUEADOS = /(pagar|confirmar\s*pagamento|finalizar\s*compra|concluir\s*pagamento|pay\s*now|place\s*order)/i;

async function screenshot(page: Page): Promise<string | null> {
  try { return (await page.screenshot({ type: 'jpeg', quality: 45, fullPage: false })).toString('base64'); }
  catch { return null; }
}

/** Dump dos rótulos visíveis (botões, links, inputs) — texto, para diagnosticar sem precisar de imagem. */
async function coletarRotulos(page: Page): Promise<string[]> {
  try {
    return await page.evaluate(() => {
      const out: string[] = [];
      const vis = (el: Element) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      document.querySelectorAll('button,[role="button"],a[role="link"],input,select').forEach((el) => {
        if (!vis(el)) return;
        const tag = el.tagName.toLowerCase();
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        const aria = (el.getAttribute('aria-label') || '').slice(0, 60);
        const ph = (el.getAttribute('placeholder') || '').slice(0, 40);
        const label = [txt, aria && `aria:${aria}`, ph && `ph:${ph}`].filter(Boolean).join(' | ');
        if (label) out.push(`${tag}: ${label}`);
      });
      return out.slice(0, 60);
    });
  } catch { return []; }
}

/**
 * Clica um rótulo por texto, SÓ se não for de pagamento. A Meta usa muito <div role> e <div> clicável,
 * então tenta botão → link → texto (div/span). Devolve true se clicou.
 */
async function clicarBotao(page: Page, re: RegExp, timeout = 12000): Promise<boolean> {
  if (BLOQUEADOS.test(re.source)) return false;
  const limite = Date.now() + timeout;
  const candidatos = [
    page.getByRole('button', { name: re }),
    page.getByRole('link', { name: re }),
    page.getByText(re),
  ];
  for (const loc of candidatos) {
    const alvo = loc.first();
    const restante = Math.max(1500, limite - Date.now());
    try {
      await alvo.waitFor({ state: 'visible', timeout: restante });
      const txt = (await alvo.textContent({ timeout: 1000 }).catch(() => '')) || '';
      if (BLOQUEADOS.test(txt)) continue;
      await alvo.click({ timeout: 4000 });
      return true;
    } catch { /* tenta o próximo seletor */ }
  }
  return false;
}

/** Gancho que captura o texto passado a clipboard.writeText (o código Pix). */
async function instalarGanchoClipboard(page: Page) {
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
 * @param opts.diagnostico  quando true, inclui screenshot base64 nos retornos (debug)
 */
export async function gerarPixMeta(
  valor: number,
  opts: { contaId?: string; diagnostico?: boolean } = {},
): Promise<ResultadoPix> {
  const conta = comPrefixo(opts.contaId || CONTA_PADRAO);
  const dbg = !!opts.diagnostico;
  const base: ResultadoPix = {
    ok: false, codigo: null, valor, validado: null, beneficiario: null,
    validade: null, conta, erro: null, etapa: 'início',
  };
  if (!(valor > 0) || valor > 100000) return { ...base, erro: `Valor inválido: R$ ${valor}.` };

  let conexao: Awaited<ReturnType<typeof conectarNavegador>> | null = null;
  let page: Page | null = null;

  const falha = async (etapa: string, erro: string): Promise<ResultadoPix> => ({
    ...base, etapa, erro,
    diagnostico: page ? await coletarRotulos(page) : [],
    screenshotB64: (dbg && page) ? await screenshot(page) : null,
  });

  try {
    conexao = await conectarNavegador();
    base.etapa = 'navegador conectado';
    page = await conexao.context.newPage();
    await instalarGanchoClipboard(page);

    // 1) Abrir o faturamento OFICIAL da conta.
    const url = `https://business.facebook.com/latest/billing_hub/accounts/details/?payment_account_id=${soDigitos(conta)}&business_id=${BUSINESS_ID}&nav_ref=zay_recarga`;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(3500);
    base.etapa = 'faturamento aberto';

    if (/login|checkpoint|two_step/i.test(page.url())) {
      return await falha('sessão', 'A sessão da Meta caiu (voltou para login). Preciso de nova autenticação.');
    }

    // 2) Adicionar saldo (rótulo real da Meta; é um <div> clicável, não <button>).
    if (!(await clicarBotao(page, /adicionar saldo|adicionar fundos|adicionar dinheiro|add (funds|money|balance)/i))) {
      return await falha('adicionar saldo', 'Não encontrei o botão "Adicionar saldo".');
    }
    await page.waitForTimeout(3000);

    // 3) Selecionar PIX (obrigatório — o cartão vem por padrão).
    const pixOpt = page.getByText(/\bpix\b/i).first();
    try { await pixOpt.waitFor({ state: 'visible', timeout: 10000 }); await pixOpt.click({ timeout: 4000 }); }
    catch { return await falha('selecionar pix', 'Não encontrei a opção PIX. Abortei para não arriscar o cartão.'); }
    await page.waitForTimeout(1500);

    // 4) Informar o valor.
    const campoValor = page.getByRole('textbox').first();
    try {
      await campoValor.waitFor({ state: 'visible', timeout: 8000 });
      await campoValor.fill(String(Math.round(valor)));
    } catch { return await falha('informar valor', 'Não encontrei o campo de valor.'); }
    await page.waitForTimeout(1200);

    // 4b) TRAVA: confirmar que PIX está selecionado (cartão não pode estar ativo).
    const pixAtivo = await page.evaluate(() => {
      const body = document.body.innerText || '';
      const temPix = /pix/i.test(body);
      const cartaoAtivo = /final \d{4}|termina em \d{4}|cart[ãa]o de cr[ée]dito selecionad/i.test(body);
      return temPix && !cartaoAtivo;
    }).catch(() => false);
    if (!pixAtivo) return await falha('confirmar pix', 'Não confirmei que PIX está selecionado (cartão pode estar ativo). Abortei por segurança.');

    // 5) Avançar para GERAR o código (nunca "Pagar/Confirmar pagamento").
    if (!(await clicarBotao(page, /avan[çc]ar|continuar|revisar|gerar.*pix|adicionar fundos/i))) {
      return await falha('avançar', 'Não encontrei um botão seguro para gerar o código (sem ser de pagamento).');
    }
    await page.waitForTimeout(4500);
    base.etapa = 'tela do código';

    // 6) Copiar o código — o gancho captura o texto do clipboard.
    await clicarBotao(page, /copiar c[óo]digo|copiar|copy code|copiar pix/i, 12000);
    await page.waitForTimeout(1300);
    let codigo = await lerCodigoCapturado(page);
    if (!codigo) { await page.waitForTimeout(2500); codigo = await lerCodigoCapturado(page); }

    if (!codigo) return await falha('copiar código', 'Cheguei na tela do código mas não capturei o Copia e Cola.');

    // 7) Validar.
    const validado = validarPix(codigo, valor);
    const ctx = await lerContextoTela(page);

    if (!validado.valido) {
      return { ...base, etapa: 'validação', codigo, validado, beneficiario: ctx.beneficiario, validade: ctx.validade,
        erro: `Código gerado mas inválido na verificação: ${validado.problemas.join(' ')}`,
        screenshotB64: dbg ? await screenshot(page) : null };
    }

    return {
      ok: true, codigo, valor, validado,
      beneficiario: validado.beneficiario || ctx.beneficiario,
      validade: ctx.validade, conta, erro: null, etapa: 'concluído',
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return await falha(base.etapa, `Falha ao gerar o Pix: ${msg}`);
  } finally {
    try { if (page) await page.close(); } catch { /* ignore */ }
    try { if (conexao) await conexao.encerrar(); } catch { /* ignore */ }
  }
}
