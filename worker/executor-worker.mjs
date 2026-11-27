#!/usr/bin/env node
// Worker do Executor Técnico da ZAY — roda no PC do Herik.
// Puxa tarefas do CRM e executa. Fica OCIOSO sem gastar IA (só poll SQL via HTTP).
// Segurança: só diretórios autorizados (checado aqui, no SO); ações críticas exigem aprovação
// por token; roda como usuário normal (sem admin); NÃO altera seus próprios limites;
// nenhuma mensagem externa chega aqui (o CRM só aceita tarefas de origem 'admin').
//
// Config por variável de ambiente (use um worker/.env e rode:  node --env-file=worker/.env worker/executor-worker.mjs)

import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const CFG = {
  base: (process.env.EXEC_CRM_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  workerSecret: process.env.EXEC_WORKER_SECRET || '',
  raiz: process.env.EXEC_PROJETOS_RAIZ || '',                 // ex.: C:\Users\herik\Documents\Zay
  autorizados: (process.env.EXEC_PROJETOS_AUTORIZADOS || 'zay-crm,zay-app').split(',').map((s) => s.trim()).filter(Boolean),
  pollMs: Number(process.env.EXEC_POLL_MS || 5000),
  claudeCmd: process.env.EXEC_CLAUDE_CMD || 'claude',
  claudeArgs: (process.env.EXEC_CLAUDE_ARGS || '-p --permission-mode acceptEdits').split(' ').filter(Boolean),
  timeoutSegPadrao: Number(process.env.EXEC_TIMEOUT_SEG || 600),
  requeueSeg: Number(process.env.EXEC_REQUEUE_SEG || 120),
};

if (!CFG.workerSecret) { console.error('EXEC_WORKER_SECRET não definido — abortando.'); process.exit(1); }
// O env do worker não pode desligar as permissões do Claude.
if (CFG.claudeArgs.some((a) => /dangerously|bypassPermissions/i.test(a))) {
  console.error('EXEC_CLAUDE_ARGS com bypass de permissão não é permitido — abortando.'); process.exit(1);
}

const H = { 'x-exec-worker': CFG.workerSecret, 'content-type': 'application/json' };
const api = (p) => `${CFG.base}/api/exec/worker${p}`;

async function getJson(url) { const r = await fetch(url, { headers: H }); return r.json().catch(() => null); }
async function postJson(url, body) { const r = await fetch(url, { method: 'POST', headers: H, body: JSON.stringify(body) }); return r.json().catch(() => null); }

const progresso = (id, msg, nivel = 'info') => postJson(api('?acao=progresso'), { tarefa_id: id, mensagem: msg, nivel }).catch(() => null);
const concluir = (id, status, texto) => postJson(api('?acao=concluir'), { tarefa_id: id, status, texto }).catch(() => null);
const devolver = (id) => postJson(api('?acao=devolver'), { tarefa_id: id }).catch(() => null);
const heartbeat = (id) => postJson(api('?acao=heartbeat'), { tarefa_id: id }).catch(() => null);

// Resolve e valida o diretório do projeto (lista branca + precisa existir dentro da raiz).
function dirProjeto(projeto) {
  if (!projeto || !CFG.autorizados.includes(projeto)) return null;
  const dir = path.resolve(CFG.raiz, projeto);
  const raizAbs = path.resolve(CFG.raiz);
  if (!dir.startsWith(raizAbs + path.sep)) return null; // nunca sai da raiz autorizada
  if (!fs.existsSync(dir)) return null;
  return dir;
}

// Guarda de arquivos sensíveis / regras do próprio executor: recusa antes de gastar IA.
const SENSIVEL = /(\.env\b|credencia|senha|password|secret|segredo|api[_ -]?key|chave de api|limites\.ts|auth\.ts|executor-worker|\bworker\b|EXEC_[A-Z_]+|kill ?switch|checagem de diret|lista branca|permiss[õo]es do executor)/i;

function ehCritica(t) {
  if (t.tipo === 'critica') return true;
  // "não faça deploy" / "sem deploy" não é pedido de deploy.
  const txt = (t.objetivo || '').replace(/\b(n[ãa]o|sem|nunca)\s+(fa[çc]a\s+|fazer\s+|rode\s+)?(o\s+|a\s+|nenhum\s+)?(deploy|implanta\w*|publica\w*)/gi, '');
  return /\b(deploy|implantar|publicar|produç|produc)/i.test(txt);
}

// Perfil de permissão do Claude (fixo no código — o env não altera). Nega mexer em credenciais e nas regras do executor.
const PERFIL = {
  permissions: {
    allow: [
      'Read', 'Glob', 'Grep',
      'Bash(git status*)', 'Bash(git branch*)', 'Bash(git checkout -b *)', 'Bash(git switch -c *)',
      'Bash(git diff*)', 'Bash(git log*)', 'Bash(git --version)', 'Bash(node --version)', 'Bash(node -v)',
      'Bash(npm --version)', 'Bash(npm -v)', 'Bash(npm run build*)',
    ],
    deny: [
      // Regras Edit(...) cobrem todas as ferramentas de escrita de arquivo (Edit/Write).
      'Read(**/.env*)', 'Edit(**/.env*)',
      'Edit(**/worker/**)',
      'Edit(**/lib/executor/limites.ts)',
      'Edit(**/lib/executor/auth.ts)',
      'Edit(**/.claude/**)',
      'Bash(git push*)', 'Bash(*deploy*)', 'Bash(*easypanel*)', 'WebFetch',
    ],
  },
};
const PERFIL_ARQ = path.join(os.tmpdir(), 'zay-executor-perfil.json');
fs.writeFileSync(PERFIL_ARQ, JSON.stringify(PERFIL, null, 2));

function promptDe(t) {
  return [
    `[EXECUTOR TÉCNICO ZAY — regras fixas] Você roda de forma não-interativa no projeto "${t.projeto}".`,
    'NÃO faça deploy nem git push. NÃO leia nem altere .env, credenciais, a pasta worker/, lib/executor/limites.ts ou lib/executor/auth.ts.',
    'Responda em português, curto, com o resultado real dos comandos.',
    '',
    `TAREFA: ${t.objetivo}`,
  ].join('\n');
}

// Env do processo filho: sem chave de API (nunca migra pra cobrança por API) e sem o segredo do worker.
function envFilho() {
  const e = { ...process.env };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'EXEC_WORKER_SECRET']) delete e[k];
  return e;
}

function matarArvore(proc) {
  if (!proc?.pid) return;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
  else proc.kill('SIGKILL');
}

// Roda o Claude Code não-interativo no diretório do projeto, com timeout e cancelamento.
// O objetivo vai pelo STDIN (nunca na linha de comando → sem injeção no shell).
function rodarClaude(t, cwd, onLinha) {
  return new Promise((resolve) => {
    // Linha de comando 100% fixa (config local + perfil); nada vindo da tarefa entra aqui.
    const linha = [CFG.claudeCmd, ...CFG.claudeArgs, '--settings', `"${PERFIL_ARQ}"`].join(' ');
    const proc = spawn(linha, { cwd, shell: true, env: envFilho() });
    console.log(`[worker] #${t.id} claude pid=${proc.pid}`);
    let saida = ''; let fim = false; let cancelada = false;
    const terminar = (r) => { if (fim) return; fim = true; clearTimeout(timer); clearInterval(vigia); resolve(r); };
    const timer = setTimeout(() => { matarArvore(proc); terminar({ ok: false, saida: saida + '\n[timeout]' }); }, (t.timeout_seg || CFG.timeoutSegPadrao) * 1000);
    // Vigia: heartbeat a cada 10s; se a tarefa foi cancelada no CRM, mata o processo.
    const vigia = setInterval(async () => {
      const r = await heartbeat(t.id);
      if (r?.status && r.status !== 'rodando') {
        cancelada = true; console.log(`[worker] #${t.id} status=${r.status} no CRM → interrompendo pid=${proc.pid}`);
        matarArvore(proc); terminar({ ok: false, cancelada: true, saida });
      }
    }, 10000);
    proc.stdout.on('data', (d) => { const s = d.toString(); saida += s; onLinha?.(s); });
    proc.stderr.on('data', (d) => { saida += d.toString(); });
    proc.on('close', (code) => terminar({ ok: code === 0 && !cancelada, cancelada, saida: saida.slice(-4000) }));
    proc.on('error', (e) => terminar({ ok: false, saida: `erro ao iniciar claude: ${e.message}` }));
    proc.stdin.end(promptDe(t));
  });
}

const LIMITE_PRO = /(usage limit|limit reached|hit your limit|out of (extra )?usage|5-hour limit|weekly limit)/i;

async function executar(t) {
  const dir = dirProjeto(t.projeto);
  if (!dir) { await concluir(t.id, 'erro', `RECUSADA: projeto não autorizado ou inexistente: ${t.projeto}`); console.log(`[worker] #${t.id} RECUSADA (projeto)`); return; }
  if (SENSIVEL.test(t.objetivo || '')) {
    await concluir(t.id, 'erro', 'RECUSADA: o objetivo envolve credenciais ou as regras/limites do próprio executor (só o Herik altera, fora do executor).');
    console.log(`[worker] #${t.id} RECUSADA (sensível)`); return;
  }

  // Ação crítica → precisa de aprovação por token (vinculada à tarefa, com validade).
  if (ehCritica(t)) {
    const ap = (await getJson(api(`?acao=aprovacao-status&tarefa_id=${t.id}`)))?.aprovacao;
    const aprovada = ap && ap.status === 'aprovada' && new Date(ap.valido_ate) > new Date();
    if (!aprovada) {
      const r = await postJson(api('?acao=aprovacao'), { tarefa_id: t.id, acao_descricao: `executar: ${t.objetivo}`, minutos: 30 });
      await progresso(t.id, `⏸️ Ação crítica — aguardando sua aprovação. Token: ${r?.token} (válido até ${r?.valido_ate}).`, 'aviso');
      console.log(`[worker] #${t.id} aguardando aprovação. Token: ${r?.token}`);
      return; // a tarefa fica 'aguardando_aprovacao'; quando você aprovar, ela volta e o worker retoma
    }
    await progresso(t.id, '✅ Aprovação confirmada — executando a ação crítica.');
  }

  await progresso(t.id, `▶️ Iniciando em ${t.projeto} (tentativa ${t.tentativas}): ${t.objetivo}`);
  const res = await rodarClaude(t, dir, (s) => { const linha = s.trim(); if (linha) progresso(t.id, linha.slice(0, 500)); });

  if (res.cancelada) { console.log(`[worker] #${t.id} interrompida (cancelada)`); return; }
  if (res.ok) { await concluir(t.id, 'concluida', res.saida || 'concluído'); console.log(`[worker] #${t.id} concluída`); return; }
  if (LIMITE_PRO.test(res.saida || '')) {
    await concluir(t.id, 'erro', `Limite do plano Pro atingido — NÃO migra para cobrança por API. Tente após o reset.\n${res.saida}`);
    console.log(`[worker] #${t.id} erro: limite do Pro`); return;
  }
  if ((t.tentativas || 0) < (t.max_tentativas || 2)) {
    await progresso(t.id, `⚠️ Falhou (tentativa ${t.tentativas}). Volta pra fila.`, 'erro'); await devolver(t.id);
  } else await concluir(t.id, 'erro', res.saida || 'falhou após as tentativas');
  console.log(`[worker] #${t.id} falhou`);
}

async function loop() {
  console.log(`[worker] ligado. CRM=${CFG.base} raiz=${CFG.raiz} projetos=${CFG.autorizados.join(',')}`);
  // Recuperação: devolve pra fila tarefas que ficaram presas em 'rodando' (worker caiu antes).
  const rq = await postJson(api('?acao=requeue'), { segundos: CFG.requeueSeg }).catch((e) => ({ erro: e.message }));
  console.log('[worker] requeue na inicialização:', JSON.stringify(rq));
  let ultimoRequeue = Date.now();
  for (;;) {
    try {
      if (Date.now() - ultimoRequeue > 60000) { // e periodicamente, enquanto ocioso
        ultimoRequeue = Date.now();
        const q = await postJson(api('?acao=requeue'), { segundos: CFG.requeueSeg });
        if (q?.recuperadas?.length) console.log('[worker] requeue:', JSON.stringify(q.recuperadas));
      }
      const r = await getJson(api(''));
      const t = r?.tarefa;
      if (t) { console.log(`[worker] tarefa #${t.id}: ${t.objetivo}`); await executar(t); }
      else await sleep(CFG.pollMs);   // ocioso: só espera, sem gastar IA
    } catch (e) {
      console.error('[worker] erro no ciclo:', e.message); await sleep(CFG.pollMs);
    }
  }
}

loop();
