// Детермінований запис 9:16 кліпів без HUD із віртуальними 3D-камерами на точних 30 fps (virtual clock rAF + image2pipe).
// Використання: node promo/capture.mjs http://127.0.0.1:4185
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] || 'http://127.0.0.1:4185';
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
    '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', '-an', dst,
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
  let locked = false, vTime = 0, dateOffset = 0, nextId = 1;
  const pending = new Map();

  performance.now = () => (locked ? vTime : realPerfNow());
  Date.now = () => (locked ? Math.round(vTime + dateOffset) : realDateNow());

  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    if (!locked) {
      const realId = realRAF((ts) => { pending.delete(id); cb(locked ? vTime : ts); });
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
    vTime = realPerfNow(); dateOffset = realDateNow() - vTime; locked = true;
    for (const entry of pending.values()) { if (entry.realId) realCAF(entry.realId); entry.realId = 0; }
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
    } catch { /* ignore */ }
    const batch = [...pending.entries()];
    pending.clear();
    for (const [, entry] of batch) entry.cb(vTime);
    return new Promise((resolve) => realRAF(() => resolve()));
  };
}

const HIDE_HUD_CSS = `
  #hud, #popups, #bubble, #say, #event, #station, #swipeHint, #gta, #end { display: none !important; }
`;

async function bootRun(css = HIDE_HUD_CSS) {
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('zk:hint', '1'); localStorage.setItem('zk:intro', '1'); } catch { /* ignore */ }
  });
  await ctx.addInitScript(installVirtualClock);
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);

  await page.goto(`${base}/game/`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
  await page.addStyleTag({ content: css });
  await page.click('#go');
  await page.waitForFunction(() => window.__zkGame?.runner?.state === 'run', { timeout: 15000 });
  await page.evaluate(() => window.__lockClock());
  return { ctx, page, assertNoErrors };
}

// 1. Інтро-катсцена без оверлеїв (?intro=1): 240 кадрів (8.00s @ 30fps, t = 2.40s -> 10.40s)
{
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.addInitScript(installVirtualClock);
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);

  await page.goto(`${base}/game/?intro=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
  await page.addStyleTag({ content: '.cut { opacity: 0 !important; pointer-events: none !important; } #hud { display: none !important; }' });
  await page.click('#go');
  await page.waitForSelector('.cut[data-on]', { timeout: 15000 });
  await page.waitForFunction(() => (document.querySelector('[data-k="time"]')?.children.length || 0) > 0, { timeout: 15000 });
  await page.evaluate(() => window.__lockClock());

  for (let w = 0; w < 72; w++) {
    await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
  }

  const dst = join(OUT, 'cutscene-hook.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 240;
  for (let f = 0; f < FRAMES; f++) {
    await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();
  assertNoErrors();
  console.log(`captured ${dst}: ${FRAMES} exact frames (8.00s @ 30fps)`);
  await ctx.close();
}

// 2. action-cinema.mp4: 180 кадрів (6.00s @ 30fps) — низький фронтальний трекінг + динамічний низький біг за спиною
{
  const { ctx, page, assertNoErrors } = await bootRun();
  await page.evaluate(() => {
    const r = window.__zkGame.runner;
    r.__cinemaF = 0;
    r.coachGap = 5.0;
    const orig = r.updateCamera.bind(r);
    r.__origUpdateCam = orig;
    r.updateCamera = (dt, snap = false) => {
      const f = r.__cinemaF;
      const cam = r.camera, p = r.p;
      if (f < 90) {
        cam.up.set(0, 1, 0);
        cam.position.set(p.x * 0.55 - 1.85, p.y + 1.45, -r.d - 4.6);
        cam.lookAt(p.x * 0.7, p.y + 1.25, -r.d + 2.8);
        cam.fov = 56;
        cam.updateProjectionMatrix();
        r.fill.intensity = 1.45;
        r.fill.color.set(0xffebd0);
        r.fill.position.set(cam.position.x, cam.position.y + 1.2, cam.position.z - 0.5);
        r.fill.target.position.set(p.x, p.y + 1.1, -r.d);
        if (r.world.wires) r.world.wires.visible = false;
      } else {
        orig(dt, snap);
        cam.position.set(p.x * 0.85 + 1.35, Math.max(p.y + 1.4, cam.position.y - 2.2), -r.d + 5.2);
        cam.lookAt(0, p.y + 1.15, -r.d - 16);
        cam.fov = 66;
        cam.updateProjectionMatrix();
      }
    };
  });

  const dst = join(OUT, 'action-cinema.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 180;
  for (let f = 0; f < FRAMES; f++) {
    await page.evaluate((frameIdx) => {
      const r = window.__zkGame.runner;
      r.__cinemaF = frameIdx;
      r.p.invulnT = 99;
      r.coachGap = 5.0;
      if (frameIdx % 4 === 0) {
        // inline autopilot
        const ahead = r.obstacles.filter((o) => o.solid && !o.hit && o.dFar > r.d - 1 && o.dNear < r.d + 28);
        const curObs = ahead.filter((o) => o.lane === r.p.lane);
        if (curObs.length) {
          if (curObs.every((o) => o.kind === 'beam')) { r.action('slide'); }
          else {
            const free = [0, 1, 2].find((l) => !ahead.some((o) => o.lane === l));
            if (free !== undefined && free !== r.p.lane) r.action(free > r.p.lane ? 'right' : 'left');
            else r.action('jump');
          }
        } else {
          const good = r.pickups.find((p) => !p.taken && p.good && p.d > r.d + 3 && p.d < r.d + 18);
          if (good && good.lane !== r.p.lane && !ahead.some((o) => o.lane === good.lane)) r.action(good.lane > r.p.lane ? 'right' : 'left');
        }
      }
    }, f);
    await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();
  const state = await page.evaluate(() => window.__zkGame?.runner?.state);
  if (state !== 'run') throw new Error(`action-cinema ended in "${state}"`);
  assertNoErrors();
  console.log(`captured ${dst}: ${FRAMES} exact frames (6.00s @ 30fps)`);
  await ctx.close();
}

// 3. morph-tarpan.mp4: 150 кадрів (5.00s @ 30fps) — крупний 3D морф тіла 190→106 кг + дах «Тарпана»
{
  const { ctx, page, assertNoErrors } = await bootRun();
  await page.evaluate(() => {
    const r = window.__zkGame.runner;
    r.__morphF = 0;
    const orig = r.updateCamera.bind(r);
    r.updateCamera = (dt, snap = false) => {
      const f = r.__morphF;
      const cam = r.camera, p = r.p;
      if (f < 75) {
        cam.up.set(0, 1, 0);
        cam.position.set(p.x + Math.sin(f * 0.03) * 1.8 + 0.85, p.y + 1.48, -r.d - 3.3);
        cam.lookAt(p.x, p.y + 1.15, -r.d);
        cam.fov = 52;
        cam.updateProjectionMatrix();
        r.fill.intensity = 1.65;
        r.fill.color.set(0xfff0d6);
        r.fill.position.set(cam.position.x, cam.position.y + 1.0, cam.position.z - 0.5);
        r.fill.target.position.set(p.x, p.y + 1.1, -r.d);
        if (r.world.wires) r.world.wires.visible = false;
      } else {
        orig(dt, snap);
      }
    };
  });

  const dst = join(OUT, 'morph-tarpan.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 150;
  for (let f = 0; f < FRAMES; f++) {
    await page.evaluate((frameIdx) => {
      const r = window.__zkGame.runner;
      r.__morphF = frameIdx;
      r.p.invulnT = 99;
      if (frameIdx < 75) {
        const w = 190 - (frameIdx / 72) * 84;
        r.kg = r.shownKg = w;
        r.kirill.setWeight(w);
        if (frameIdx % 12 === 0) r.burst(r.p.x, r.p.y + 1.1, -r.d, 0x35e08b, 6, 2.2, 2.6);
        if (frameIdx % 6 === 0) {
          const ahead = r.obstacles.filter((o) => o.solid && !o.hit && o.dFar > r.d - 1 && o.dNear < r.d + 28);
          if (ahead.some((o) => o.lane === r.p.lane)) {
            const free = [0, 1, 2].find((l) => !ahead.some((o) => o.lane === l));
            if (free !== undefined && free !== r.p.lane) r.action(free > r.p.lane ? 'right' : 'left');
            else r.action('jump');
          }
        }
      } else if (frameIdx === 75) {
        r.startBoost();
      }
    }, f);
    await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();
  const state = await page.evaluate(() => window.__zkGame?.runner?.state);
  if (state !== 'run') throw new Error(`morph-tarpan ended in "${state}"`);
  assertNoErrors();
  console.log(`captured ${dst}: ${FRAMES} exact frames (5.00s @ 30fps)`);
  await ctx.close();
}

// 4. gta-busted.mp4: 96 кадрів (3.20s @ 30fps) — чистий Stage 2 slow-mo GTA-фінал + присідання
{
  const { ctx, page, assertNoErrors } = await bootRun();
  for (let w = 0; w < 18; w++) {
    await page.evaluate(() => { const r = window.__zkGame.runner; r.coachGap = 3.6; });
    await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
  }
  await page.evaluate(() => {
    const r = window.__zkGame.runner;
    r.p.hearts = 0;
    r.caught();
  });

  const dst = join(OUT, 'gta-busted.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 96;
  for (let f = 0; f < FRAMES; f++) {
    await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();
  const gtaAttr = await page.evaluate(() => document.body.dataset.gta || '');
  if (gtaAttr !== 'coach') throw new Error(`gta-busted missing data-gta="coach" (got "${gtaAttr}")`);
  assertNoErrors();
  console.log(`captured ${dst}: ${FRAMES} exact frames (3.20s @ 30fps)`);
  await ctx.close();
}

// 5. Живий сайт (390×844 @2x): 115 кадрів (3.83s @ 30fps) — #tablo (150,0 кг) → #prognoz + повзунок
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);

  await page.goto(`${base}/`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(1500);

  const { tabloY, prognozY } = await page.evaluate(() => ({
    tabloY: Math.max(0, Math.round((document.querySelector('#tablo')?.getBoundingClientRect().top || 0) + window.scrollY - 24)),
    prognozY: Math.max(0, Math.round((document.querySelector('#prognoz')?.getBoundingClientRect().top || 0) + window.scrollY - 24)),
  }));

  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
  const dst = join(OUT, 'site.mp4');
  const pipe = startPipe(dst);
  const FRAMES = 115;
  let lastVal = -1;

  for (let f = 0; f < FRAMES; f++) {
    let y = tabloY;
    if (f <= 26) y = tabloY;
    else if (f <= 54) y = tabloY + (prognozY - tabloY) * easeIO((f - 26) / 28);
    else y = prognozY;

    let sliderVal = null;
    if (f >= 56) {
      const k = Math.min(1, (f - 56) / 48);
      const rounded = Math.round(112 - 16 * k); // 112 → 96 (ніколи 90)
      if (rounded !== lastVal) { lastVal = rounded; sliderVal = rounded; }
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
  console.log(`captured ${dst}: ${FRAMES} exact frames (5.50s @ 30fps)`);
  await ctx.close();
}

await browser.close();
console.log('ALL 5 STUDIO CINEMA CLIPS CAPTURED');
