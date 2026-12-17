// Детермінований запис 9:16 кліпів під 11 ефір: 3D-екшн із Dutch-angle + живий сайт (табло → прогноз → івент).
// Використання: node capture-ep11.mjs (сама піднімає локальний vite preview і гасить його після запису).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const promoDir = import.meta.dirname;
const repoDir = path.resolve(promoDir, '..');
const OUT = path.join(promoDir, 'public', 'clips');
mkdirSync(OUT, { recursive: true });

const req = createRequire(path.join(repoDir, 'package.json'));
const { chromium } = req('playwright');

const base = 'http://127.0.0.1:4186';
const srv = spawn(process.execPath, [path.join(repoDir, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', '4186', '--strictPort', '--bypass-lock'], {
  cwd: repoDir,
  stdio: ['ignore', 'pipe', 'pipe'],
});
srv.stderr.on('data', (d) => process.stderr.write(d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUp(url) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await sleep(250);
  }
  throw new Error('preview server did not start');
}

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

const swArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let browser;

try {
  await waitUp(base);
  browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] })
    .catch(() => chromium.launch({ channel: 'chrome', args: swArgs }))
    .catch(() => chromium.launch({ channel: 'msedge', args: swArgs }));

  // 1. ep11-action-hyper.mp4: 210 кадрів (7.00s @ 30fps) — Залізний хлопець 2.0 Showcase
  //   0..50f:   Shot A — нічний перон (Bloom + PMREM рельси + тіні), Бос 1 Тренер
  //   50..110f: Shot B — Бос 3 Суддя Антибонусу: червоні >>> шеврони + неонові ворота + прохід у зелені
  //   110..160f: Shot C — Сліпий перегін + Золотий скін + Залізна воля (шлейф + 3D ударна хвиля)
  //   160..210f: Shot D — Бос 2 Броньований Потяг-Буфет із замками й мигалкою
  {
    const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('zk:hint', '1'); localStorage.setItem('zk:intro', '1'); } catch { /* ignore */ }
      Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
    });
    await ctx.addInitScript(installVirtualClock);
    const page = await ctx.newPage();
    const assertNoErrors = attachErrorGuard(page);

    await page.goto(`${base}/game/?mock=ep11`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
    await page.addStyleTag({ content: HIDE_HUD_CSS });
    await page.click('#go');
    await page.waitForFunction(() => window.__zkGame?.runner?.state === 'run', null, { timeout: 60000 });
    await page.evaluate(() => {
      window.__lockClock();
      const r = window.__zkGame.runner;
      r.__ep11F = 0;
      r.coachGap = 5.5;
      r.kg = r.shownKg = 145;
      r.kirill.setWeight(145);
      const orig = r.updateCamera.bind(r);
      r.updateCamera = (dt, snap = false) => {
        const f = r.__ep11F;
        const cam = r.camera, p = r.p;
        if (f < 50) {
          cam.up.set(0.12, 1, 0).normalize();
          cam.position.set(p.x * 0.62 - 1.85, p.y + 1.18, -r.d - 4.0);
          cam.lookAt(p.x * 0.72, p.y + 1.16, -r.d + 2.4);
          cam.fov = 62;
          cam.updateProjectionMatrix();
          r.fill.intensity = 1.65;
          r.fill.color.set(0xffe6bd);
          r.fill.position.set(cam.position.x, cam.position.y + 1.1, cam.position.z - 0.5);
          r.fill.target.position.set(p.x, p.y + 1.1, -r.d);
          if (r.world.wires) r.world.wires.visible = false;
        } else if (f < 110) {
          cam.up.set(0, 1, 0);
          orig(dt, snap);
          cam.position.set(p.x * 0.78 + 0.9, Math.max(p.y + 1.9, cam.position.y - 1.5), -r.d + 5.2);
          cam.lookAt(0, p.y + 1.28, -r.d - 24);
          cam.fov = 68;
          cam.updateProjectionMatrix();
        } else if (f < 160) {
          cam.up.set(-0.07, 1, 0).normalize();
          orig(dt, snap);
          cam.position.set(p.x * 0.75 - 1.05, Math.max(p.y + 1.65, cam.position.y - 1.5), -r.d + 4.3);
          cam.lookAt(p.x * 0.4, p.y + 1.05, -r.d - 16);
          cam.fov = 72;
          cam.updateProjectionMatrix();
        } else {
          cam.up.set(0.05, 1, 0).normalize();
          orig(dt, snap);
          cam.position.set(p.x * 0.8 + 0.8, Math.max(p.y + 1.75, cam.position.y - 1.4), -r.d + 4.8);
          cam.lookAt(r.boss?.bossX ?? 0, p.y + 1.35, -r.d - 19);
          cam.fov = 70;
          cam.updateProjectionMatrix();
        }
      };
    });

    const dst = path.join(OUT, 'ep11-action-hyper.mp4');
    const pipe = startPipe(dst);
    const FRAMES = 210;
    for (let f = 0; f < FRAMES; f++) {
      await page.evaluate((frameIdx) => {
        const g = window.__zkGame, r = g.runner;
        r.__ep11F = frameIdx;
        r.p.invulnT = 99;
        r.coachGap = 5.5;
        if (frameIdx === 50) {
          g.triggerBoss(3);
        } else if (frameIdx === 110) {
          r.boss.reset();
          g.setSkin('gold');
          g.setDarkStretch(true);
          g.triggerIronMode();
        } else if (frameIdx === 160) {
          g.setDarkStretch(false);
          r.p.ironT = 0;
          r.kirill.setIronGlow(false);
          g.triggerBoss(2);
        }
        if (frameIdx === 114 || frameIdx === 138) {
          r.triggerRing(r.p.x, 0.12, -r.d, 0xffd23f);
        }
        if (frameIdx === 178 && r.boss.active) {
          r.boss.hitBoss(1, 'ГАНТЕЛЬ В БОСА!');
          r.triggerRing(r.boss.bossX, 0.12, -r.d - 18, 0xffd23f);
        }
        if (frameIdx >= 110 && frameIdx < 160) {
          r.p.ironT = Math.max(r.p.ironT, 2.5);
          if (frameIdx % 4 === 0) r.burst(r.p.x, r.p.y + 0.6, -r.d + 0.5, 0xffd23f, 8, 3.6, 4.2);
        }
        if (frameIdx >= 160 && frameIdx % 5 === 0) {
          r.burst(r.p.x, r.p.y + 0.5, -r.d + 0.5, 0xff9f43, 6, 3.0, 3.4);
        }
        if (frameIdx % 4 === 0) {
          if (r.boss.active && r.boss.id === 3 && r.boss.gateWave) {
            const want = r.boss.gateWave.goodLane;
            if (want !== r.p.lane) r.action(want > r.p.lane ? 'right' : 'left');
          } else {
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
              const good = r.pickups.find((pk) => !pk.taken && pk.good && pk.d > r.d + 3 && pk.d < r.d + 18);
              if (good && good.lane !== r.p.lane && !ahead.some((o) => o.lane === good.lane)) r.action(good.lane > r.p.lane ? 'right' : 'left');
            }
          }
        }
      }, f);
      await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
      await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
    }
    await pipe.close();
    const state = await page.evaluate(() => window.__zkGame?.runner?.state);
    if (state !== 'run') throw new Error(`ep11-action-hyper ended in "${state}"`);
    assertNoErrors();
    console.log(`captured ${dst}: ${FRAMES} exact frames (7.00s @ 30fps)`);
    await ctx.close();
  }

  // 2. ep11-site-live.mp4: 120 кадрів (4.00s @ 30fps) — #tablo (145 кг + Темний перегін) → #prognoz → [data-event]
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
    const page = await ctx.newPage();
    const assertNoErrors = attachErrorGuard(page);

    await page.goto(`${base}/?mock=ep11`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForSelector('[data-event]:not([hidden])', { timeout: 15000 });
    // Забезпечуємо миттєву видимість усіх секцій без затримки IntersectionObserver
    await page.evaluate(() => {
      document.querySelectorAll('.reveal').forEach((el) => el.setAttribute('data-in', ''));
    });
    await page.waitForTimeout(800);

    const { tabloY, prognozY, eventY } = await page.evaluate(() => ({
      tabloY: Math.max(0, Math.round((document.querySelector('#tablo')?.getBoundingClientRect().top || 0) + window.scrollY - 16)),
      prognozY: Math.max(0, Math.round((document.querySelector('#prognoz')?.getBoundingClientRect().top || 0) + window.scrollY - 16)),
      eventY: Math.max(0, Math.round((document.querySelector('[data-event]')?.getBoundingClientRect().top || 0) + window.scrollY - 40)),
    }));

    const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
    const dst = path.join(OUT, 'ep11-site-live.mp4');
    const pipe = startPipe(dst);
    const FRAMES = 120;
    let lastVal = -1;

    for (let f = 0; f < FRAMES; f++) {
      let y = tabloY;
      if (f <= 32) y = tabloY;
      else if (f <= 56) y = tabloY + (prognozY - tabloY) * easeIO((f - 32) / 24);
      else if (f <= 78) y = prognozY;
      else if (f <= 100) y = prognozY + (eventY - prognozY) * easeIO((f - 78) / 22);
      else y = eventY;

      let sliderVal = null;
      if (f >= 56 && f <= 78) {
        const k = Math.min(1, (f - 56) / 20);
        const rounded = Math.round(118 - 20 * k); // 118 → 98 (без спойлера 90)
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
    console.log(`captured ${dst}: ${FRAMES} exact frames (4.00s @ 30fps)`);
    await ctx.close();
  }

  // 3. Clean Mobile context: знімаємо свіжу 2.0 Story Card PNG (1080x1920)
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const assertNoErrors = attachErrorGuard(page);
    await page.goto(`${base}/game/?mock=ep11`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('#start:not([hidden])', { timeout: 60000 });
    await page.click('#go');
    await page.waitForFunction(() => window.__zkGame?.runner?.state === 'run', null, { timeout: 30000 });
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
      const r = window.__zkGame.runner;
      r.d = 1950;
      r.lostKg = 52.4;
      r.stats.bosses = 3;
      r.stats.parries = 2;
      r.stats.maxCombo = 24;
      r.stats.tarpans = 2;
      r.stats.junk = 0;
      r.crash(null);
      r.endT = 1.0;
      r.skipEnd();
    });
    await page.waitForSelector('#shareCard', { timeout: 10000 });
    await page.click('#shareCard');
    await page.waitForSelector('.cardview img', { timeout: 15000 });
    const cardBytes = await page.evaluate(async () => {
      const src = document.querySelector('.cardview img').src;
      const buf = await fetch(src).then((res) => res.arrayBuffer());
      return [...new Uint8Array(buf)];
    });
    const cardDst = path.join(OUT, 'ep11-story-card.png');
    writeFileSync(cardDst, Buffer.from(cardBytes));
    assertNoErrors();
    console.log(`captured ${cardDst} (fresh 2.0 Story Card)`);
    await ctx.close();
  }

  await browser.close();
  console.log('EP11 STUDIO V3 CLIPS READY');
} finally {
  srv.kill();
}
