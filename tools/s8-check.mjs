// s8b: воспроизведение и проверка трёх багов раннера (камера при смене колеи, провал в вагон, подписи станций в HUD).
//   node tools/s8-check.mjs <url игры> <папка> [--only=lane,roof,hud]
// Один прогон на каждый вьюпорт: на HD 520 долгие циклы не гоняем. Печатает замеры JSON и кладёт кадры в папку.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [url = 'http://localhost:5179/game/', out = 'docs/review/s8/after'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const want = (k) => !only.length || only.includes(k);
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

async function open(vp, dsf) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf, hasTouch: vp.width < 800, isMobile: vp.width < 800 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__zkGame?.runner && document.body.dataset.state === 'start', null, { timeout: 90000 });
  await sleep(800);
  await page.evaluate(() => document.getElementById('go').click());
  await page.waitForFunction(() => window.__zkGame.runner.state === 'run', null, { timeout: 10000 });
  return { ctx, page };
}

// запись кадров: каждый rAF после смены колеи — позиция Кирилла, его таза (кость) и камеры
const recorder = `window.zkRec = (n, keep) => new Promise((res) => {
  const r = window.__zkGame.runner, rows = [];
  let hips = null; r.kirill.model.traverse((o) => { if (!hips && o.isBone && /pelvis|hips/i.test(o.name)) hips = o; });
  const v = new (r.camera.position.constructor)();
  const tick = () => {
    if (hips) hips.getWorldPosition(v);
    const p = r.p;
    rows.push({ t: +performance.now().toFixed(0), lane: p.lane, px: +p.x.toFixed(2), hipX: +(v.x).toFixed(2), camX: +r.camera.position.x.toFixed(2), y: +p.y.toFixed(2), hipY: +(v.y).toFixed(2), ground: p.ground, anim: r.kirill.current?.getClip().name, state: r.state });
    if (keep) keep(r);
    if (rows.length >= n) res(rows); else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});`;

for (const [tag, vp, dsf] of [['1440', { width: 1440, height: 900 }, 1], ['390', { width: 390, height: 844 }, 2]]) {
  if (want('lane')) {
    const { ctx, page } = await open(vp, dsf);
    await page.addScriptTag({ content: recorder });
    await page.evaluate(() => { const r = window.__zkGame.runner; r.clearAhead(400, false); r.coachGap = 20; });
    await sleep(600);
    const shots = [];
    const rec = page.evaluate(() => window.zkRec(40));
    await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < 4; i++) { await page.screenshot({ path: `${out}/lane-${tag}-${i}.png` }); shots.push(i); }
    const rows = await rec;
    const dev = rows.map((r) => Math.abs(r.hipX - r.px));
    console.log(JSON.stringify({ test: 'lane', tag, maxHipOffset: Math.max(...dev).toFixed(2), rows: rows.filter((_, i) => i % 3 === 0) }));
    // слабкий ноутбук: 20 і 30 кадрів/с — кадр гоним руками з фіксованим dt, як у грі при просіданні
    for (const fps of [20, 30]) {
      const lane = await page.evaluate((fps) => {
        const r = window.__zkGame.runner, dt = 1 / fps, rows = [];
        r.renderer.setAnimationLoop(null);
        r.clearAhead(400, false); r.coachGap = 20; r.p.x = [-3.3, 0, 3.3][r.p.lane]; r.p.vx = 0;
        for (let i = 0; i < 10; i++) r.frame(dt, false);
        const x0 = r.p.x;
        r.action(r.p.lane > 0 ? 'left' : 'right');
        const target = [-3.3, 0, 3.3][r.p.lane];
        for (let i = 0; i < 14; i++) { r.frame(dt, false); rows.push({ px: +r.p.x.toFixed(2), camX: +r.camera.position.x.toFixed(2) }); }
        return { target, x0, rows };
      }, fps);
      // найдальше за ціль у бік, протилежний старту (переліт); норма — 0
      const over = Math.max(0, ...lane.rows.map((r) => (r.px - lane.target) * Math.sign(lane.target - lane.x0)));
      console.log(JSON.stringify({ test: `lane${fps}`, tag, target: lane.target, overshoot: over.toFixed(2), px: lane.rows.map((r) => r.px).join(' '), camX: lane.rows.map((r) => r.camX).join(' ') }));
      // кадри: 1-й, 2-й, 3-й кадр після натискання при 20 fps
      if (fps === 20) {
        await page.evaluate(() => { const r = window.__zkGame.runner; for (let i = 0; i < 20; i++) r.frame(0.05, false); r.action(r.p.lane > 0 ? 'left' : 'right'); });
        for (let i = 0; i < 3; i++) { await page.evaluate(() => window.__zkGame.runner.frame(0.05)); await page.screenshot({ path: `${out}/lane20-${tag}-${i}.png` }); }
      }
    }
    await ctx.close();
  }
  if (want('roof')) {
    const { ctx, page } = await open(vp, dsf);
    await page.addScriptTag({ content: recorder });
    // высоты крыш моделей против PHYS.ROOF (3.57)
    const heights = await page.evaluate(() => {
      const r = window.__zkGame.runner, o = {};
      for (const [k, m] of Object.entries(r.park.models)) if (m.box) o[k] = +(m.box.max?.y ?? m.box[1]?.[1] ?? NaN).toFixed(2);
      return o;
    });
    console.log(JSON.stringify({ test: 'heights', tag, heights }));
    // крышевой состав с рампой: ставим Кирилла за 30 м до рампы в его колею, дальше он бежит сам
    const info = await page.evaluate(() => {
      const r = window.__zkGame.runner, obs = r.track.obstacles;
      const ramp = obs.find((o) => o.kind === 'ramp' && o.d > 300);
      const train = obs.find((o) => o.kind === 'train' && o.lane === ramp.lane && Math.abs(o.d - (ramp.d + 7)) < 0.6);
      r.d = ramp.d - 30; r.p.lane = r.p.laneFrom = ramp.lane; r.p.x = [-3.3, 0, 3.3][ramp.lane]; r.coachGap = 20;
      return { ramp: ramp.d, lane: ramp.lane, train: train && { d: train.d, len: train.len, cars: train.cars } };
    });
    console.log(JSON.stringify({ test: 'roof-setup', tag, info }));
    const keepAlive = (r) => { r.coachGap = 20; };
    const rows = await page.evaluate(() => window.zkRec(150, (r) => { r.coachGap = 20; r.p.invulnT = 0; }));
    console.log(JSON.stringify({ test: 'roof', tag, rows: rows.filter((_, i) => i % 6 === 0) }));
    await page.screenshot({ path: `${out}/roof-${tag}.png` });
    await ctx.close();
  }
  if (want('hud')) {
    const { ctx, page } = await open(vp, dsf);
    await sleep(500);
    const labels = await page.evaluate(() => [...document.querySelectorAll('[class*="route"] *, [class*="progress"] *')]
      .filter((e) => e.children.length === 0 && e.textContent.trim() && e.getBoundingClientRect().width)
      .map((e) => { const b = e.getBoundingClientRect(); return { t: e.textContent.trim(), x: +b.left.toFixed(1), r: +b.right.toFixed(1), y: +b.top.toFixed(1) }; }));
    console.log(JSON.stringify({ test: 'hud', tag, labels }));
    await page.screenshot({ path: `${out}/hud-${tag}.png`, clip: { x: 0, y: 0, width: vp.width, height: 160 } });
    await ctx.close();
  }
}
await browser.close();
