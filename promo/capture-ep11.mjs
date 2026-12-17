// Детермінований запис 9:16 кліпів під 11 ефір (48 с, 7 глав): 3 окремі 3D-сцени 1.0× + живий сайт (210f) + Story Card 2.0.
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

async function captureGameplayClip(browser, filename, framesCount, initInPageStr, tickInPageStr) {
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('zk:hint', '1'); localStorage.setItem('zk:intro', '1'); } catch { /* ignore */ }
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
  });
  await ctx.addInitScript(installVirtualClock);
  const page = await ctx.newPage();
  const assertNoErrors = attachErrorGuard(page);

  await page.goto(`${base}/game/?mock=ep11&winter=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
  await page.addStyleTag({ content: HIDE_HUD_CSS });
  await page.click('#go');
  await page.waitForFunction(() => window.__zkGame?.runner?.state === 'run', null, { timeout: 60000 });

  await page.evaluate((initCode) => {
    window.__lockClock();
    const g = window.__zkGame, r = g.runner;
    r.__ep11F = 0;
    r.p.invulnT = 99;
    r.coachGap = 5.5;
    r.kg = r.shownKg = 145;
    r.kirill.setWeight(145);
    r.openPerkChoice = () => {};
    r.__dodgeAhead = () => {
      const ahead = r.obstacles.filter((o) => o.solid && !o.hit && o.dFar > r.d - 1 && o.dNear < r.d + 28);
      const curObs = ahead.filter((o) => o.lane === r.p.lane);
      if (curObs.length) {
        if (curObs.every((o) => o.kind === 'beam')) r.action('slide');
        else {
          const free = [0, 1, 2].find((l) => !ahead.some((o) => o.lane === l));
          if (free !== undefined && free !== r.p.lane) r.action(free > r.p.lane ? 'right' : 'left');
          else r.action('jump');
        }
      } else {
        const good = r.pickups.find((pk) => !pk.taken && pk.good && pk.d > r.d + 3 && pk.d < r.d + 18);
        if (good && good.lane !== r.p.lane && !ahead.some((o) => o.lane === good.lane)) {
          r.action(good.lane > r.p.lane ? 'right' : 'left');
        }
      }
    };
    const orig = r.updateCamera.bind(r);
    const fn = new Function('g', 'r', 'origUpdateCamera', initCode);
    fn(g, r, orig);
  }, initInPageStr);

  const dst = path.join(OUT, filename);
  const pipe = startPipe(dst);
  for (let f = 0; f < framesCount; f++) {
    await page.evaluate(({ frameIdx, tickCode }) => {
      const g = window.__zkGame, r = g.runner;
      r.__ep11F = frameIdx;
      r.p.invulnT = 99;
      r.coachGap = 5.5;
      const fn = new Function('g', 'r', 'frameIdx', tickCode);
      fn(g, r, frameIdx);
    }, { frameIdx: f, tickCode: tickInPageStr });
    await page.evaluate((ms) => window.__stepFrame(ms), 1000 / 30);
    await pipe.write(await page.screenshot({ type: 'jpeg', quality: 92 }));
  }
  await pipe.close();
  const state = await page.evaluate(() => window.__zkGame?.runner?.state);
  if (state !== 'run') throw new Error(`${filename} ended in "${state}"`);
  assertNoErrors();
  console.log(`captured ${dst}: ${framesCount} exact frames (${(framesCount / 30).toFixed(2)}s @ 30fps)`);
  await ctx.close();
}

const swArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let browser;

try {
  await waitUp(base);
  browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] })
    .catch(() => chromium.launch({ channel: 'chrome', args: swArgs }))
    .catch(() => chromium.launch({ channel: 'msedge', args: swArgs }));

  // 1a. ep11-shot1-run.mp4 (210f = 7.00s): Пробіжка на рейках 2.0 + плавний обліт до Боса 2 Потяг-Буфет
  await captureGameplayClip(
    browser,
    'ep11-shot1-run.mp4',
    210,
    `
      const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
      r.updateCamera = (dt, snap = false) => {
        const f = r.__ep11F;
        const cam = r.camera, p = r.p;
        if (f < 75) {
          cam.up.set(0.10, 1, 0).normalize();
          cam.position.set(p.x * 0.62 - 1.85, p.y + 1.18, -r.d - 4.2);
          cam.lookAt(p.x * 0.72, p.y + 1.16, -r.d + 2.0);
          cam.fov = 62;
          cam.updateProjectionMatrix();
          r.fill.intensity = 1.65;
          r.fill.color.set(0xffe6bd);
          r.fill.position.set(cam.position.x, cam.position.y + 1.1, cam.position.z - 0.5);
          r.fill.target.position.set(p.x, p.y + 1.1, -r.d);
          if (r.world.wires) r.world.wires.visible = false;
        } else if (f < 105) {
          const t = easeIO((f - 75) / 30);
          origUpdateCamera(dt, snap);
          const endPosX = p.x * 0.8 + 0.75;
          const endPosY = Math.max(p.y + 1.8, cam.position.y - 1.3);
          const endPosZ = -r.d + 4.9;
          const startPosX = p.x * 0.62 - 1.85;
          const startPosY = p.y + 1.18;
          const startPosZ = -r.d - 4.2;
          const lookX = (p.x * 0.72) * (1 - t) + (r.boss?.bossX ?? 0) * t;
          const lookY = (p.y + 1.16) * (1 - t) + (p.y + 1.35) * t;
          const lookZ = (-r.d + 2.0) * (1 - t) + (-r.d - 19) * t;
          cam.up.set(0.10 * (1 - t) + 0.04 * t, 1, 0).normalize();
          cam.position.set(
            startPosX + (endPosX - startPosX) * t,
            startPosY + (endPosY - startPosY) * t,
            startPosZ + (endPosZ - startPosZ) * t,
          );
          cam.lookAt(lookX, lookY, lookZ);
          cam.fov = 62 + 6 * t;
          cam.updateProjectionMatrix();
          if (r.world.wires) r.world.wires.visible = true;
        } else {
          cam.up.set(0.04, 1, 0).normalize();
          origUpdateCamera(dt, snap);
          cam.position.set(p.x * 0.8 + 0.75, Math.max(p.y + 1.8, cam.position.y - 1.3), -r.d + 4.9);
          cam.lookAt(r.boss?.bossX ?? 0, p.y + 1.35, -r.d - 19);
          cam.fov = 68;
          cam.updateProjectionMatrix();
          if (r.world.wires) r.world.wires.visible = true;
        }
      };
    `,
    `
      if (frameIdx === 18) g.spawnGift?.(14, r.p.lane);
      if (frameIdx === 95) g.triggerBoss(2);
      if ((frameIdx === 140 || frameIdx === 178) && r.boss.active) {
        r.boss.hp = Math.max(r.boss.hp, 2);
        r.boss.hitBoss(1, 'ГАНТЕЛЬ В БОСА!');
        r.triggerRing(r.boss.bossX, 0.12, -r.d - 18, 0xffd23f);
        r.burst(r.boss.bossX, 1.8, -r.d - 17, 0xffd23f, 18, 4.5, 4.8);
      }
      if (frameIdx >= 105 && frameIdx % 5 === 0) {
        r.burst(r.p.x, r.p.y + 0.5, -r.d + 0.5, 0xff9f43, 5, 2.8, 3.2);
      }
      if (frameIdx % 4 === 0) r.__dodgeAhead();
    `,
  );

  // 1b. ep11-shot2-gates.mp4 (210f = 7.00s): Бос 3 Суддя Антибонусу + неонові ворота + 2 прориви крізь зелені ворота
  await captureGameplayClip(
    browser,
    'ep11-shot2-gates.mp4',
    210,
    `
      r.__wasCrossed = false;
      r.updateCamera = (dt, snap = false) => {
        const cam = r.camera, p = r.p;
        cam.up.set(0, 1, 0);
        origUpdateCamera(dt, snap);
        cam.position.set(p.x * 0.72 + 0.55, Math.max(p.y + 2.05, cam.position.y - 1.3), -r.d + 5.4);
        cam.lookAt(0, p.y + 1.32, -r.d - 25);
        cam.fov = 66;
        cam.updateProjectionMatrix();
      };
    `,
    `
      if (frameIdx === 10) g.triggerBoss(3);
      if (r.boss.active && frameIdx < 165) r.boss.hp = Math.max(r.boss.hp, 2);
      const crossed = Boolean(r.boss.gateWave?.crossed);
      if (crossed && !r.__wasCrossed) {
        r.triggerRing(r.p.x, 0.12, -r.d, 0x35e08b);
      }
      r.__wasCrossed = crossed;
      if (frameIdx % 3 === 0) {
        if (r.boss.active && r.boss.id === 3 && r.boss.gateWave) {
          const want = r.boss.gateWave.goodLane;
          if (want !== r.p.lane) r.action(want > r.p.lane ? 'right' : 'left');
        } else {
          r.__dodgeAhead();
        }
      }
    `,
  );

  // 1c. ep11-shot3-iron.mp4 (210f = 7.00s): Темний перегін із фарою -> Золотий скін + Залізна воля + ударні хвилі
  await captureGameplayClip(
    browser,
    'ep11-shot3-iron.mp4',
    210,
    `
      g.setSkin('christmas');
      g.setDarkStretch(true);
      r.updateCamera = (dt, snap = false) => {
        const f = r.__ep11F;
        const cam = r.camera, p = r.p;
        cam.up.set(f >= 95 ? -0.05 : 0, 1, 0).normalize();
        origUpdateCamera(dt, snap);
        cam.position.set(p.x * 0.75 - 0.85, Math.max(p.y + 1.75, cam.position.y - 1.4), -r.d + 4.7);
        cam.lookAt(p.x * 0.4, p.y + 1.1, -r.d - 18);
        cam.fov = f >= 95 ? Math.min(71, 68 + (f - 95) * 0.25) : 68;
        cam.updateProjectionMatrix();
      };
    `,
    `
      if (frameIdx === 95) {
        g.setSkin('gold');
        g.triggerIronMode();
        r.triggerRing(r.p.x, 0.12, -r.d, 0xffd23f);
      }
      if (frameIdx === 148) {
        r.triggerRing(r.p.x, 0.12, -r.d, 0xffd23f);
      }
      if (frameIdx >= 95) {
        r.p.ironT = Math.max(r.p.ironT, 2.5);
        if (frameIdx % 4 === 0) r.burst(r.p.x, r.p.y + 0.6, -r.d + 0.5, 0xffd23f, 8, 3.6, 4.2);
      }
      if (frameIdx % 4 === 0) r.__dodgeAhead();
    `,
  );

  // 2. ep11-site-live.mp4: 210 кадрів (7.00s @ 30fps) — спокійний проїзд сайту: #tablo -> #prognoz (118->102) -> [data-event]
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
    const page = await ctx.newPage();
    const assertNoErrors = attachErrorGuard(page);

    await page.goto(`${base}/?mock=ep11&winter=1`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForSelector('[data-event]:not([hidden])', { timeout: 15000 });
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
    const FRAMES = 210;
    let lastVal = -1;

    for (let f = 0; f < FRAMES; f++) {
      let y = tabloY;
      if (f <= 65) y = tabloY;
      else if (f <= 100) y = tabloY + (prognozY - tabloY) * easeIO((f - 65) / 35);
      else if (f <= 155) y = prognozY;
      else if (f <= 185) y = prognozY + (eventY - prognozY) * easeIO((f - 155) / 30);
      else y = eventY;

      let sliderVal = null;
      if (f >= 100 && f <= 155) {
        const k = Math.min(1, (f - 100) / 50);
        const rounded = Math.round(118 - 16 * k); // 118 -> 102 (без спойлера 90)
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
    console.log(`captured ${dst}: ${FRAMES} exact frames (7.00s @ 30fps)`);
    await ctx.close();
  }

  // 3. Clean Mobile context: свіжа 2.0 Story Card PNG (1080x1920)
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const assertNoErrors = attachErrorGuard(page);
    await page.goto(`${base}/game/?mock=ep11&winter=1`, { waitUntil: 'load', timeout: 60000 });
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
  console.log('EP11 STUDIO V4 (48s) CLIPS READY');
} finally {
  srv.kill();
}
