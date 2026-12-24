#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function getArg(flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  return args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1] : '';
}

const hasFlag = (flag) => args.includes(flag);
const allowLarge = hasFlag('--allow-large');
const liveMode = hasFlag('--live');
const reviewName = getArg('--review');

const PRIMITIVE_RE = /\bnew\s+(?:THREE\.)?(BoxGeometry|SphereGeometry|CylinderGeometry|ConeGeometry|TorusGeometry)\s*\(/;
const GUARDED_FILES = ['src/game/hero.js', 'src/game/runner.js', 'src/game/boss.js', 'src/game/ghost.js'];
const MAX_GAME_ADDED_LINES = 450;

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx'),
    ...opts,
  });
  return res;
}

function getDiffText() {
  const branchRes = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = (branchRes.stdout || '').trim();

  if (branch && branch !== 'main') {
    const mergeBase = run('git', ['merge-base', 'main', 'HEAD']);
    if (mergeBase.status === 0 && mergeBase.stdout.trim()) {
      const committed = run('git', ['diff', '-U0', `${mergeBase.stdout.trim()}...HEAD`, '--', 'src/game/']);
      const working = run('git', ['diff', '-U0', 'HEAD', '--', 'src/game/']);
      return `${committed.stdout || ''}\n${working.stdout || ''}`;
    }
  }
  const working = run('git', ['diff', '-U0', 'HEAD', '--', 'src/game/']);
  return working.stdout || '';
}

function checkDiff() {
  const diff = getDiffText();
  const lines = diff.split(/\r?\n/);
  let currentFile = '';
  let gameAdded = 0;
  const violations = [];

  for (const line of lines) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6).trim();
      continue;
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      const content = line.slice(1);
      if (currentFile.startsWith('src/game/')) gameAdded++;
      if (GUARDED_FILES.includes(currentFile) && PRIMITIVE_RE.test(content) && !content.includes('// vfx-only')) {
        violations.push({ file: currentFile, line: content.trim() });
      }
    }
  }

  return { gameAdded, violations };
}

function checkReviewFolder(name) {
  if (!name) return { ok: true, count: 0 };
  const dir = path.join(ROOT, 'docs', 'review', name);
  if (!fs.existsSync(dir)) return { ok: false, reason: `Папка docs/review/${name}/ не найдена.` };
  const pngs = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.png'));
  if (pngs.length === 0) return { ok: false, reason: `В docs/review/${name}/ нет ни одного .png скриншота.` };
  return { ok: true, count: pngs.length, dir };
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function killProcessTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

async function runLiveCheck(name) {
  const outName = name || 'live-gate';
  const outDir = path.join(ROOT, 'docs', 'review', outName);
  fs.mkdirSync(outDir, { recursive: true });

  const distGame = path.join(ROOT, 'dist', 'game', 'index.html');
  if (!fs.existsSync(distGame)) {
    console.log('[gate] dist/ отсутствует, запускаю npm run build...');
    const build = run('npm', ['run', 'build'], { stdio: 'inherit' });
    if (build.status !== 0) {
      throw new Error('npm run build завершился с ошибкой.');
    }
  }

  const port = 4179;
  const url = `http://127.0.0.1:${port}/game/`;
  const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    shell: process.platform === 'win32',
    detached: process.platform !== 'win32',
    stdio: 'ignore',
  });

  const pageErrors = [];
  const consoleErrors = [];
  let browser = null;

  try {
    const ready = await waitForServer(url, 15000);
    if (!ready) throw new Error(`Сервер ${url} не поднялся за 15 с.`);

    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

    page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500);

    const startBtn = page.locator('button:has-text("Грати"), button:has-text("Старт"), #play, .play-btn').first();
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click().catch(() => {});
    }

    const marks = [
      { delay: 0, file: 't00s.png' },
      { delay: 3000, file: 't03s.png' },
      { delay: 7000, file: 't10s.png' },
      { delay: 5000, file: 't15s.png' },
    ];

    for (const m of marks) {
      if (m.delay > 0) await page.waitForTimeout(m.delay);
      await page.screenshot({ path: path.join(outDir, m.file) });
      console.log(`[gate] сохранён ${path.join('docs', 'review', outName, m.file)}`);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    killProcessTree(server);
  }

  return { pageErrors, consoleErrors, outDir };
}

async function main() {
  let failed = false;

  console.log('[gate] 1/4 Unit-тесты...');
  const testFiles = fs
    .readdirSync(path.join(ROOT, 'tests'))
    .filter((f) => f.endsWith('.test.mjs'))
    .sort()
    .map((f) => path.join('tests', f));
  const tests = run(process.execPath, ['--test', ...testFiles], { stdio: 'inherit' });
  if (tests.status !== 0) {
    console.error('[gate] FAIL: unit-тесты не прошли.');
    failed = true;
  }

  console.log('[gate] 2/4 Проверка диффа на примитивы и размер среза...');
  const { gameAdded, violations } = checkDiff();
  if (violations.length > 0) {
    console.error('[gate] FAIL: найдены новые 3D-примитивы без "// vfx-only":');
    for (const v of violations) console.error(`  - ${v.file}: ${v.line}`);
    failed = true;
  } else {
    console.log('[gate] OK: новых немаркированных примитивов в hero.js/runner.js/boss.js/ghost.js нет.');
  }

  if (gameAdded > MAX_GAME_ADDED_LINES) {
    const msg = `[gate] WARN: в src/game/ добавлено ${gameAdded} строк (лимит среза ${MAX_GAME_ADDED_LINES}).`;
    if (allowLarge) console.warn(`${msg} Пропущено из-за --allow-large.`);
    else console.warn(`${msg} Рекомендуется разбить на меньшие PR (1 фича = 1 PR).`);
  } else {
    console.log(`[gate] OK: размер диффа в src/game/ = +${gameAdded} строк.`);
  }

  if (liveMode) {
    console.log('[gate] 3/4 Живой Playwright-прогон (0s -> 3s -> 10s -> 15s)...');
    const live = await runLiveCheck(reviewName);
    if (live.consoleErrors.length > 0) {
      console.warn(`[gate] WARN: console.error (${live.consoleErrors.length}):`);
      for (const e of live.consoleErrors.slice(0, 5)) console.warn(`  - ${e}`);
    }
    if (live.pageErrors.length > 0) {
      console.error(`[gate] FAIL: pageerror (${live.pageErrors.length}):`);
      for (const e of live.pageErrors) console.error(`  - ${e}`);
      failed = true;
    } else {
      console.log(`[gate] OK: живой прогон без pageerror.`);
    }
  } else {
    console.log('[gate] 3/4 Живой прогон пропущен (добавь --live для серии кадров).');
  }

  if (reviewName) {
    console.log(`[gate] 4/4 Проверка доказательств docs/review/${reviewName}/...`);
    const rev = checkReviewFolder(reviewName);
    if (!rev.ok) {
      console.error(`[gate] FAIL: ${rev.reason}`);
      failed = true;
    } else {
      console.log(`[gate] OK: найдено ${rev.count} PNG в docs/review/${reviewName}/.`);
    }
  } else {
    console.log('[gate] 4/4 Проверка docs/review/ пропущена (добавь --review <код-среза>).');
  }

  if (failed) {
    console.error('[gate] ИТОГ: FAIL');
    process.exit(1);
  }
  console.log('[gate] ИТОГ: PASS');
}

main().catch((err) => {
  console.error('[gate] ERROR:', err.message || err);
  process.exit(1);
});
