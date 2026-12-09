// Запис реальних 9:16 кліпів із локального preview сайту й 3D-гри через CDP Page.startScreencast → ffconcat (1080×1920, 30 fps).
// Використання: node capture.mjs http://127.0.0.1:4178
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] || 'http://127.0.0.1:4178';
const OUT = join(import.meta.dirname, 'public', 'clips');
const RAW = join(import.meta.dirname, 'raw');
mkdirSync(OUT, { recursive: true });
mkdirSync(RAW, { recursive: true });

const swArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] })
  .catch(() => chromium.launch({ channel: 'chrome', args: swArgs }));

function attachErrorGuard(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err?.message || String(err)));
  return () => {
    if (errors.length) throw new Error(`pageerror: ${errors.join(' | ')}`);
  };
}

async function captureScreencast(page, name, durationMs, tickFn) {
  const rawDir = join(RAW, name);
  rmSync(rawDir, { recursive: true, force: true });
  mkdirSync(rawDir, { recursive: true });

  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let active = true;

  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    if (!active) return;
    const idx = frames.length + 1;
    const filename = `f_${String(idx).padStart(5, '0')}.jpg`;
    writeFileSync(join(rawDir, filename), Buffer.from(data, 'base64'));
    frames.push({
      file: filename,
      t: metadata?.timestamp || Date.now() / 1000,
    });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });

  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 92,
    maxWidth: 1080,
    maxHeight: 1920,
    everyNthFrame: 1,
  });

  const start = Date.now();
  while (Date.now() - start < durationMs) {
    if (tickFn) await tickFn(Date.now() - start);
    await page.waitForTimeout(80);
  }

  active = false;
  await cdp.send('Page.stopScreencast').catch(() => {});
  await cdp.detach().catch(() => {});

  if (frames.length < 10) {
    throw new Error(`${name}: captured only ${frames.length} frames (< 10)`);
  }

  const targetSec = durationMs / 1000;
  const t0 = frames[0].t;
  const lines = ['ffconcat version 1.0'];
  let covered = 0;

  for (let i = 0; i < frames.length; i++) {
    let dur;
    if (i < frames.length - 1) {
      dur = Math.max(0.016, Math.min(0.6, frames[i + 1].t - frames[i].t));
    } else {
      const lastRel = frames[i].t - t0;
      const rem = Math.max(targetSec - Math.max(covered, lastRel), 0.033);
      dur = Math.max(0.033, Math.min(0.6, rem));
    }
    covered += dur;
    lines.push(`file '${frames[i].file}'`);
    lines.push(`duration ${dur.toFixed(4)}`);
  }
  lines.push(`file '${frames[frames.length - 1].file}'`);

  writeFileSync(join(rawDir, 'list.ffconcat'), `${lines.join('\n')}\n`);

  const dst = join(OUT, `${name}.mp4`);
  const res = spawnSync('ffmpeg', [
    '-y', '-f', 'concat', '-safe', '0', '-i', 'list.ffconcat',
    '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-an', dst,
  ], { cwd: rawDir, encoding: 'utf8' });

  if (res.status !== 0) {
    throw new Error(`ffmpeg failed for ${name}: ${res.stderr}`);
  }
  console.log(`captured ${dst}: ${frames.length} screencast frames, timeline ~${covered.toFixed(2)}s`);
}

// 1. Катсцена (?intro=1): 9,3 с
{
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);
  await page.goto(`${base}/game/?intro=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
  await page.click('#go');
  await page.waitForSelector('.cut[data-on]', { timeout: 15000 });
  await captureScreencast(page, 'cutscene', 9300, null);
  assertNoErrors();
  await ctx.close();
}

// 2. Живий геймплей: біг, маневри, частинки, буст «Тарпан»
{
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);
  await page.goto(`${base}/game/`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
  await page.evaluate(() => { try { localStorage.setItem('zk:hint', '1'); } catch {} });
  await page.click('#go');
  await page.waitForTimeout(1300);

  let boosted = false;
  let lastMove = 0;
  await captureScreencast(page, 'gameplay', 8500, async (elapsed) => {
    if (!boosted && elapsed > 4500) {
      boosted = true;
      await page.evaluate(() => { const r = window.__zkGame?.runner; if (r?.state === 'run') r.startBoost(); });
    }
    if (elapsed - lastMove > 420) {
      lastMove = elapsed;
      await page.evaluate(() => {
        const r = window.__zkGame?.runner;
        if (!r || r.state !== 'run') return;
        const laneObs = r.obstacles.filter((o) => o.solid && !o.hit && o.dNear > r.d && o.dNear < r.d + 24);
        if (laneObs.some((o) => o.lane === r.p.lane)) {
          const free = [0, 1, 2].find((l) => !laneObs.some((o) => o.lane === l));
          if (free !== undefined && free !== r.p.lane) r.action(free > r.p.lane ? 'right' : 'left');
          else r.action('jump');
        } else {
          const good = r.pickups.find((p) => !p.taken && p.good && p.d > r.d + 2 && p.d < r.d + 16);
          if (good && good.lane !== r.p.lane && !laneObs.some((o) => o.lane === good.lane)) r.action(good.lane > r.p.lane ? 'right' : 'left');
        }
      });
    }
  });
  assertNoErrors();
  await ctx.close();
}

// 3. Живий сайт (390×844 @2x = 780×1688): табло 150 кг, колія, повзунок прогнозу
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);
  await page.goto(`${base}/`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(600);
  await page.keyboard.press('Shift');

  let scrolledTablo = false, scrolledPrognoz = false, sliderStep = 0;
  const sliderVals = [108, 104, 100, 96, 94];
  await captureScreencast(page, 'site', 6200, async (elapsed) => {
    if (!scrolledTablo && elapsed > 1700) {
      scrolledTablo = true;
      await page.evaluate(() => document.querySelector('#tablo')?.scrollIntoView({ behavior: 'smooth' }));
    }
    if (!scrolledPrognoz && elapsed > 3400) {
      scrolledPrognoz = true;
      await page.evaluate(() => document.querySelector('#prognoz')?.scrollIntoView({ behavior: 'smooth' }));
    }
    if (elapsed > 4400 && sliderStep < sliderVals.length && elapsed > 4400 + sliderStep * 280) {
      const val = sliderVals[sliderStep++];
      await page.evaluate((v) => {
        const el = document.querySelector('[data-forecast-range]');
        if (!el) return;
        el.value = String(v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, val);
    }
  });
  assertNoErrors();
  await ctx.close();
}

await browser.close();
console.log('ALL PROMO CLIPS CAPTURED');
