// Детермінований запис 9:16 кліпів із локального preview на точних 30 fps без пропусків кадрів (virtual clock rAF + image2pipe).
// Використання: node promo/capture.mjs http://127.0.0.1:4178
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] || 'http://127.0.0.1:4178';
const OUT = join(import.meta.dirname, 'public', 'clips');
mkdirSync(OUT, { recursive: true });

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

function startPipe(dst) {
  const ff = spawn('ffmpeg', [
    '-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', '30', '-i', '-',
    '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=yuv420p',
    '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-pix_fmt', 'yuv420p', '-an', dst,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  ff.stderr.on('data', (c) => { stderr += c.toString(); });
  const done = new Promise((resolve, reject) => {
    ff.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-800)}`))));
  });
  return {
    write: (buf) => new Promise((r) => (ff.stdin.write(buf) ? r() : ff.stdin.once('drain', r))),
    close: async () => { ff.stdin.end(); await done; },
  };
}

function installVirtualClock() {
  const realRAF = window.requestAnimationFrame.bind(window);
  const realCAF = window.cancelAnimationFrame.bind(window);
  const realPerfNow = performance.now.bind(performance);
  const realDateNow = Date.now.bind(Date);
  let locked = false;
  let vTime = 0;
  let dateOffset = 0;
  let nextId = 1;
  const pending = new Map();

  performance.now = () => (locked ? vTime : realPerfNow());
  Date.now = () => (locked ? Math.round(vTime + dateOffset) : realDateNow());

  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    if (!locked) {
      const realId = realRAF((ts) => {
        pending.delete(id);
        cb(locked ? vTime : ts);
      });
      pending.set(id, { cb, realId });
    } else {
      pending.set(id, { cb, realId: 0 });
    }
    return id;
  };

  window.cancelAnimationFrame = (id) => {
    const entry = pending.get(id);
    if (entry?.realId) realCAF(entry.realId);
    pending.delete(id);
  };

  window.__lockClock = () => {
    if (locked) return;
    vTime = realPerfNow();
    dateOffset = realDateNow() - vTime;
    locked = true;
    for (const entry of pending.values()) {
      if (entry.realId) realCAF(entry.realId);
      entry.realId = 0;
    }
  };

  window.__stepFrame = (ms) => {
    vTime += ms;
    try {
      for (const a of document.getAnimations()) {
        if (a.playState === 'finished') continue;
        if (a.playState === 'running') a.pause();
        const ct = typeof a.currentTime === 'number' ? a.currentTime : 0;
        const next = ct + ms;
        const end = a.effect?.getComputedTiming?.().endTime;
        if (typeof end === 'number' && Number.isFinite(end) && next >= end) a.finish();
        else a.currentTime = next;
      }
    } catch { /* ignore Web Animations edge */ }
    const batch = [...pending.entries()];
    pending.clear();
    for (const [, entry] of batch) {
      entry.cb(vTime);
    }
    return new Promise((resolve) => realRAF(() => resolve()));
  };
}

// 1. Катсцена (?intro=1): 279 кадрів = рівно 9,30 с на 30 fps
{
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.addInitScript(installVirtualClock);
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);

  await page.goto(`${base}/game/?intro=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
  await page.addStyleTag({ content: '.cut__skip { display: none !important; }' });
  await page.click('#go');
  await page.waitForSelector('.cut[data-on]', { timeout: 15000 });
  await page.waitForFunction(() => (document.querySelector('[data-k="time"]')?.children.length || 0) > 0, { timeout: 15000 });
  await page.evaluate(() => window.__lockClock());

  const dst = join(OUT, 'cutscene.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 279;
  for (let f = 0; f < FRAMES; f++) {
    await page.evaluate((dtMs) => window.__stepFrame(dtMs), 1000 / 30);
    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();
  assertNoErrors();
  console.log(`captured ${dst}: ${FRAMES} exact frames (9.30s @ 30fps)`);
  await ctx.close();
}

// 2. Живий геймплей: 255 кадрів = рівно 8,50 с на 30 fps (підказку вимкнено, уворот + підбір, «Тарпан» на 4,60 с)
{
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('zk:hint', '1');
      localStorage.setItem('zk:intro', '1');
    } catch { /* ignore opaque origin */ }
  });
  await ctx.addInitScript(installVirtualClock);
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);

  await page.goto(`${base}/game/`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
  await page.click('#go');
  await page.waitForFunction(() => window.__zkGame?.runner?.state === 'run', { timeout: 15000 });
  await page.evaluate(() => window.__lockClock());

  const dst = join(OUT, 'gameplay.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 255;
  for (let f = 0; f < FRAMES; f++) {
    if (f === 138) {
      await page.evaluate(() => {
        const r = window.__zkGame?.runner;
        if (r?.state === 'run') r.startBoost();
      });
    } else if (f % 6 === 0 && f < 138) {
      await page.evaluate(() => {
        const r = window.__zkGame?.runner;
        if (!r || r.state !== 'run') return;
        const ahead = r.obstacles.filter((o) => o.solid && !o.hit && o.dFar > r.d - 1 && o.dNear < r.d + 28);
        const curObs = ahead.filter((o) => o.lane === r.p.lane);
        if (curObs.length) {
          if (curObs.every((o) => o.kind === 'overhead')) {
            r.action('slide');
            return;
          }
          const free = [0, 1, 2].find((l) => !ahead.some((o) => o.lane === l));
          if (free !== undefined && free !== r.p.lane) {
            r.action(free > r.p.lane ? 'right' : 'left');
          } else {
            r.action('jump');
          }
          return;
        }
        const good = r.pickups.find((p) => !p.taken && p.good && p.d > r.d + 3 && p.d < r.d + 18);
        if (good && good.lane !== r.p.lane && !ahead.some((o) => o.lane === good.lane)) {
          r.action(good.lane > r.p.lane ? 'right' : 'left');
        }
      });
    }
    await page.evaluate((dtMs) => window.__stepFrame(dtMs), 1000 / 30);
    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();

  const endState = await page.evaluate(() => window.__zkGame?.runner?.state);
  if (endState !== 'run') {
    throw new Error(`gameplay ended early in state "${endState}"`);
  }
  assertNoErrors();
  console.log(`captured ${dst}: ${FRAMES} exact frames (8.50s @ 30fps), state=${endState}`);
  await ctx.close();
}

// 3. Живий сайт (390×844 @2x): 186 кадрів = рівно 6,20 с на 30 fps (hero → #tablo → #prognoz + повзунок)
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);

  await page.goto(`${base}/`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(900);

  const { tabloY, prognozY } = await page.evaluate(() => ({
    tabloY: Math.max(0, Math.round((document.querySelector('#tablo')?.getBoundingClientRect().top || 0) + window.scrollY - 24)),
    prognozY: Math.max(0, Math.round((document.querySelector('#prognoz')?.getBoundingClientRect().top || 0) + window.scrollY - 24)),
  }));

  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
  const dst = join(OUT, 'site.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 186;
  let lastVal = -1;

  for (let f = 0; f < FRAMES; f++) {
    let y = 0;
    if (f <= 35) y = 0;
    else if (f <= 65) y = tabloY * easeIO((f - 35) / 30);
    else if (f <= 104) y = tabloY;
    else if (f <= 134) y = tabloY + (prognozY - tabloY) * easeIO((f - 104) / 30);
    else y = prognozY;

    let sliderVal = null;
    if (f >= 135) {
      const k = Math.min(1, (f - 135) / 42);
      const rounded = Math.round(110 - 18 * k);
      if (rounded !== lastVal) {
        lastVal = rounded;
        sliderVal = rounded;
      }
    }

    await page.evaluate(({ scrollY, val }) => {
      window.scrollTo(0, scrollY);
      if (val !== null) {
        const el = document.querySelector('[data-forecast-range]');
        if (el) {
          el.value = String(val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      return new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }, { scrollY: Math.round(y), val: sliderVal });

    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();
  assertNoErrors();
  console.log(`captured ${dst}: ${FRAMES} exact frames (6.20s @ 30fps)`);
  await ctx.close();
}

await browser.close();
console.log('ALL PROMO CLIPS CAPTURED');
