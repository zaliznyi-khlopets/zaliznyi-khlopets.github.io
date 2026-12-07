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
    let { ctx, page } = await open(vp, dsf);
    // блок roofHop (patterns.js): состав A з рампою в крайній колії, состав B у середній із заходом на 18 м.
    // Кирило на даху A перестрибує на дах B. Перебираємо момент натискання і частоту кадрів; провал — коли
    // він над B у колії B, а ноги нижче даху (у вагоні) чи гра закінчилась ударом.
    const sweep = await page.evaluate(() => {
      const r = window.__zkGame.runner, LN = [-3.3, 0, 3.3], ROOF = 3.57;
      r.renderer.setAnimationLoop(null);
      let seed = 0, A = null, B = null;
      for (let s = 1; s < 400 && !B; s++) {
        r.reset(s);
        const obs = r.track.obstacles;
        for (const o of obs) {
          if (o.kind !== 'train' || !o.runnable || o.lane === 1 || o.d < 200) continue;
          const b = obs.find((x) => x.kind === 'train' && x.runnable && x.lane === 1 && Math.abs(x.d - (o.d + o.len - 18)) < 0.6);
          if (b) { seed = s; A = { d: o.d, len: o.len, lane: o.lane }; B = { d: b.d, len: b.len }; break; }
        }
      }
      const out = [];
      for (const fps of [60, 30, 20]) for (const mode of ['side', 'jump+side', 'side+jump']) for (let off = -12; off <= 10; off += 2) {
        r.reset(seed); r.state = 'run'; r.kirill.play('Run', { fade: 0 });
        r.d = A.d - 14; r.p.lane = r.p.laneFrom = A.lane; r.p.x = LN[A.lane];
        const dir = A.lane === 0 ? 'right' : 'left', dt = 1 / fps;
        let done = false, minY = 99, landed = false, n = 0;
        while (r.state === 'run' && r.d < B.d + B.len - 4 && n++ < 2000) {
          r.coachGap = 20;
          if (!done && r.d >= B.d + off) {
            done = true;
            if (mode === 'side') r.action(dir);
            else if (mode === 'jump+side') { r.action('jump'); r.action(dir); }
            else { r.action(dir); r.frame(dt, false); r.action('jump'); }
          }
          r.frame(dt, false);
          const overB = r.d > B.d + 0.5 && r.d < B.d + B.len - 0.5 && Math.abs(r.p.x - LN[1]) < 0.8 && r.p.lane === 1;
          if (overB) { minY = Math.min(minY, r.p.y); if (r.p.ground && Math.abs(r.p.y - ROOF) < 0.01) landed = true; }
        }
        out.push({ fps, mode, off, state: r.state, lane: r.p.lane, y: +r.p.y.toFixed(2), minYoverB: minY === 99 ? null : +minY.toFixed(2), landed, sank: minY < ROOF - 0.1 && minY !== 99 });
      }
      return { seed, A, B, out };
    });
    const bad = sweep.out.filter((o) => o.sank || (o.state !== 'run' && o.off >= 0));
    console.log(JSON.stringify({ test: 'roofHop', tag, seed: sweep.seed, A: sweep.A, B: sweep.B, runs: sweep.out.length, bad: bad.length }));
    for (const o of sweep.out) console.log(JSON.stringify(o));
    // глухий состав C (не дахи) у сусідній колії попереду: з даху A стрибок убік на нього.
    // Провал — Кирило живий, над C, а ноги нижче справжнього верху моделі C (у кузові).
    const wall = await page.evaluate(() => {
      const r = window.__zkGame.runner, LN = [-3.3, 0, 3.3];
      const H = (c) => r.park.models[typeof c === 'string' ? c : c.name]?.box.max.y ?? 3.57;
      let seed = 0, A = null, C = null;
      for (let s = 1; s < 400 && !C; s++) {
        r.reset(s);
        const obs = r.track.obstacles;
        for (const o of obs) {
          if (o.kind !== 'train' || !o.runnable || o.top < 3 || o.d < 200) continue;
          const c = obs.find((x) => x.kind === 'train' && !x.runnable && !x.s && Math.abs(x.lane - o.lane) === 1 && x.d > o.d + 3 && x.d < o.d + o.len - 8);
          if (c) { seed = s; A = { d: o.d, len: o.len, lane: o.lane }; C = { d: c.d, len: c.len, lane: c.lane, cars: c.cars.map((x) => x.name || x), h: +Math.max(...c.cars.map(H)).toFixed(2) }; break; }
        }
      }
      const out = [];
      for (const fps of [60, 20]) for (let off = -6; off <= -1; off += 1) {
        r.reset(seed); r.state = 'run'; r.kirill.play('Run', { fade: 0 });
        r.d = A.d - 14; r.p.lane = r.p.laneFrom = A.lane; r.p.x = LN[A.lane];
        const dir = C.lane > A.lane ? 'right' : 'left', dt = 1 / fps;
        let done = false, pen = 0, n = 0;
        // справжній верх вагона C під Кирилом (з моделей парку, незалежно від коду гри)
        const carTop = (d) => { let z = C.d; for (const c of C.cars) { const L = r.lens[c]; if (d <= z + L + 0.3) return H(c); z += L + 0.55; } return 0; };
        while (r.state === 'run' && r.d < C.d + C.len && n++ < 2000) {
          r.coachGap = 20;
          if (!done && r.d >= C.d + off) { done = true; r.action('jump'); r.action(dir); }
          r.frame(dt, false);
          const overC = r.d > C.d + 0.3 && r.d < C.d + C.len && Math.abs(r.p.x - LN[C.lane]) < 1.0;
          if (overC && r.state === 'run') pen = Math.max(pen, carTop(r.d) - r.p.y);
        }
        // після удару: де Кирило лежить через 2 с — на кузові чи провалився крізь вагон на землю
        const yHit = r.p.y, overC = r.d > C.d + 0.3 && r.d < C.d + C.len;
        if (r.state === 'dead') for (let i = 0; i < 2 * fps; i++) r.frame(dt, false);
        out.push({ fps, off, state: r.state, yHit: +yHit.toFixed(2), carTop: overC ? +carTop(r.d).toFixed(2) : null, overC, yAfter2s: +r.p.y.toFixed(2), sankIntoC: +pen.toFixed(2) });
      }
      return { seed, A, C, out };
    });
    console.log(JSON.stringify({ test: 'roofWall', tag, seed: wall.seed, A: wall.A, C: wall.C, worstSink: Math.max(...wall.out.map((o) => o.sankIntoC)) }));
    for (const o of wall.out) console.log(JSON.stringify(o));
    // кадри того самого стрибка (60 fps, натиснув за 3 м до C) у свіжій сторінці — без екрана кінця від перебору:
    // над кузовом C і через секунду після удару
    await ctx.close();
    ({ ctx, page } = await open(vp, dsf));
    await page.evaluate(({ A, C, seed }) => {
      const r = window.__zkGame.runner, LN = [-3.3, 0, 3.3];
      r.reset(seed); r.state = 'run'; r.kirill.play('Run', { fade: 0 });
      r.d = A.d - 14; r.p.lane = r.p.laneFrom = A.lane; r.p.x = LN[A.lane];
      window.zkStep = (until) => { let n = 0; while (!until(r) && n++ < 600) { r.coachGap = 20; r.frame(1 / 60, false); } r.frame(1 / 60); };
      window.zkStep((r) => r.d >= C.d - 3); r.action('jump'); r.action(C.lane > A.lane ? 'right' : 'left');
    }, wall);
    await page.evaluate((C) => window.zkStep((r) => r.state !== 'run' || (r.d > C.d + 0.5 && Math.abs(r.p.x - [-3.3, 0, 3.3][C.lane]) < 0.6 && r.p.vy < 0 && r.p.y < 4.2)), wall.C);
    await page.screenshot({ path: `${out}/roofwall-${tag}-0.png` });
    await page.evaluate(() => { let t = 0; window.zkStep(() => (t += 1 / 60) > 1.2); });
    await page.screenshot({ path: `${out}/roofwall-${tag}-1.png` });
    console.log(JSON.stringify({ test: 'roofwall-frame', tag, at: await page.evaluate(() => { const r = window.__zkGame.runner, c = r.camera.position; return { state: r.state, d: +r.d.toFixed(1), x: +r.p.x.toFixed(2), y: +r.p.y.toFixed(2), lane: r.p.lane, cam: [c.x, c.y, -c.z].map((v) => +v.toFixed(2)) }; }) }));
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
