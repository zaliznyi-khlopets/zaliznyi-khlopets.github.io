// Кадры игры для критики (QUALITY.md): все состояния на 390×844 и 1440×900 + кадры для gif геймплея.
//   node tools/game-shots.mjs <url игры> <папка> [--only=start,run] [--gif]
// Chromium на аппаратном GPU (ANGLE/D3D11), как tools/character-fps.mjs. Забег ведёт автопилот tools/game-bot.js.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const [url = 'http://localhost:5173/game/', out = 'docs/review/s4/shots'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const gif = process.argv.includes('--gif');
mkdirSync(out, { recursive: true });
const bot = fileURLToPath(new URL('./game-bot.js', import.meta.url));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const want = (k) => !only.length || only.includes(k);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(vp, { query = '', reduced = false, dsf = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf, reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: vp.width < 800, isMobile: vp.width < 800 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.type(), m.text().slice(0, 200)); });
  await page.goto(url + query);
  return { ctx, page };
}
const ready = (page) => page.waitForFunction(() => window.__zkGame?.runner && document.body.dataset.state === 'start', null, { timeout: 60000 });
async function run(page, sec, seed) {
  await page.addScriptTag({ path: bot });
  await page.evaluate((s) => { if (s) window.__zkGame.runner.reset(s); document.getElementById('go').click(); window.zkBot.start(); }, seed);
  await sleep(sec * 1000);
}

for (const [tag, vp, dsf] of [['390', { width: 390, height: 844 }, 2], ['1440', { width: 1440, height: 900 }, 1]]) {
  if (want('loader')) {
    const { ctx, page } = await open(vp, { dsf });
    await page.route('**/models/kirill.glb', async (r) => { await sleep(2500); r.continue(); }); // задержка: ловим поезд на полпути
    await page.reload();
    await sleep(1300);
    await page.screenshot({ path: `${out}/${tag}-loader.png` });
    await ctx.close();
  }
  if (want('start')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page); await sleep(1200);
    await page.screenshot({ path: `${out}/${tag}-start.png` });
    await ctx.close();
  }
  if (want('run') || want('coach') || want('boost') || want('station') || want('pause') || want('end')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page);
    await run(page, 9, 20261204);
    if (want('run')) await page.screenshot({ path: `${out}/${tag}-run.png` });
    if (want('coach')) { // тренер на хвості: тримаємо відстань 5 м секунду, щоб промінь і тінь розгорілися
      await page.evaluate(() => { const r = window.__zkGame.runner; window.__pin = setInterval(() => { r.coachGap = 5; }, 16); });
      await sleep(1500);
      await page.screenshot({ path: `${out}/${tag}-coach.png` });
      await page.evaluate(() => { clearInterval(window.__pin); window.__zkGame.runner.coachGap = 16; });
      await sleep(600);
    }
    if (want('boost')) {
      await page.evaluate(() => { const r = window.__zkGame.runner; r.startBoost(); });
      await sleep(1600);
      await page.screenshot({ path: `${out}/${tag}-boost.png` });
      await sleep(5500);
    }
    if (want('station')) {
      await page.evaluate(() => { const r = window.__zkGame.runner; r.d = 985; r.obstacles.forEach((o) => r.freeObstacle(o)); r.obstacles = []; r.pickups.forEach((p) => r.freePickup(p)); r.pickups = []; r.gen.nextD = 1000; r.gen.spans = []; });
      await sleep(1800);
      await page.screenshot({ path: `${out}/${tag}-station.png` });
    }
    if (want('pause')) {
      await page.evaluate(() => window.__zkGame.runner.pause(true));
      await sleep(700);
      await page.screenshot({ path: `${out}/${tag}-pause.png` });
      await page.evaluate(() => window.__zkGame.runner.pause(false));
    }
    if (want('end')) {
      await page.evaluate(() => { window.zkBot.stop(); const r = window.__zkGame.runner; r.coachGap = 4; for (let i = 0; i < 3; i++) r.bump(1); });
      await sleep(3200);
      await page.screenshot({ path: `${out}/${tag}-caught.png` });
    }
    await ctx.close();
  }
  if (want('finish')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page);
    await run(page, 2, 20261205);
    await page.evaluate(() => { const r = window.__zkGame.runner; r.d = 3330; r.kg = 128.4; r.time = 245; r.stationNext = 3; r.world.goTo(3, true); r.world.station(3, r.park); r.obstacles.forEach((o) => r.freeObstacle(o)); r.obstacles = []; r.gen.nextD = 3341; r.gen.spans = []; });
    await sleep(2000);
    await page.screenshot({ path: `${out}/${tag}-approach.png` });
    await sleep(6500);
    await page.screenshot({ path: `${out}/${tag}-finish.png` });
    await ctx.close();
  }
  if (want('nogl')) {
    const { ctx, page } = await open(vp, { dsf, query: '?nogl=1' });
    await sleep(1500);
    await page.screenshot({ path: `${out}/${tag}-nogl.png` });
    await ctx.close();
  }
  if (want('offline')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page);
    await ctx.setOffline(true);
    await sleep(600);
    await page.screenshot({ path: `${out}/${tag}-offline.png` });
    await ctx.close();
  }
  if (want('reduced')) {
    const { ctx, page } = await open(vp, { dsf, reduced: true });
    await ready(page);
    await run(page, 5, 20261206);
    await page.screenshot({ path: `${out}/${tag}-reduced.png` });
    await ctx.close();
  }
}
if (gif) {
  // ~7 с геймплея: кадры каждые 80 мс → ffmpeg собирает gif (см. docs/review/s4/README.md)
  mkdirSync(`${out}/gif`, { recursive: true });
  const { ctx, page } = await open({ width: 390, height: 844 }, { dsf: 1 });
  await ready(page);
  await run(page, 14, 20261207);
  for (let i = 0; i < 90; i++) { await page.screenshot({ path: `${out}/gif/f${String(i).padStart(3, '0')}.png` }); await sleep(40); }
  await ctx.close();
}
await browser.close();
console.log('OK', out);
