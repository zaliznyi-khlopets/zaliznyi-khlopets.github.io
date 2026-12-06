// Кадры игры для критики (QUALITY.md): все состояния на 390×844 и 1440×900 + ролики трёх разных забегов.
//   node tools/game-shots.mjs <url игры> <папка> [--only=start,run,...] [--video]
// Chromium на аппаратном GPU (ANGLE/D3D11), как tools/character-fps.mjs. Забег ведёт автопилот tools/game-bot.js.
// Телепорт по трассе: r.d = …; r.clearAhead(…) — трасса построена целиком при reset(seed), спавн догоняет сам.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync, renameSync } from 'node:fs';

const [url = 'http://localhost:5176/game/', out = 'docs/review/s5g/1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const video = process.argv.includes('--video');
mkdirSync(out, { recursive: true });
const bot = fileURLToPath(new URL('./game-bot.js', import.meta.url));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const want = (k) => !only.length || only.includes(k);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(vp, { query = '', reduced = false, dsf = 1, record = null } = {}) {
  const ctx = await browser.newContext({
    viewport: vp, deviceScaleFactor: dsf, reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: vp.width < 800, isMobile: vp.width < 800,
    ...(record ? { recordVideo: { dir: record, size: vp } } : {}),
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await page.goto(url + query);
  return { ctx, page };
}
const ready = (page) => page.waitForFunction(() => window.__zkGame?.runner && document.body.dataset.state === 'start', null, { timeout: 90000 });
const shot = (page, tag, name) => page.screenshot({ path: `${out}/${tag}-${name}.png` });
async function run(page, sec, seed, at = 0) {
  await page.addScriptTag({ path: bot });
  await page.evaluate(({ s, at }) => {
    const r = window.__zkGame.runner;
    if (s) r.reset(s);
    document.getElementById('go').click();
    if (at) setTimeout(() => window.zkTeleport(at), 900);
    window.zkBot.start();
  }, { s: seed, at });
  await sleep(sec * 1000);
}
// телепорт: станции до точки считаются пройденными, впереди чисто 40 м
const teleport = `window.zkTeleport = (at) => {
  const r = window.__zkGame.runner;
  r.d = at; r.clearAhead(40, false);
  const idx = r.stationReached(); r.stationNext = idx + 1; r.world.goTo(idx, true); r.world.station(idx, r.park);
};`;

for (const [tag, vp, dsf] of [['390', { width: 390, height: 844 }, 2], ['1440', { width: 1440, height: 900 }, 1]]) {
  if (want('loader')) {
    const { ctx, page } = await open(vp, { dsf });
    await page.route('**/models/kirill*.glb', async (r) => { await sleep(3000); r.continue(); });
    await page.reload(); await sleep(1300);
    await shot(page, tag, 'loader');
    await ctx.close();
  }
  if (want('start')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page); await sleep(1200);
    await shot(page, tag, 'start-day');
    await page.click('#modeFree'); await sleep(500);
    await shot(page, tag, 'start-free');
    await ctx.close();
  }
  if (want('rival')) { // пришёл по ссылке друга
    const { ctx, page } = await open(vp, { dsf, query: '?vs=23.4&n=Мар%27яна' });
    await ready(page); await sleep(1200);
    await shot(page, tag, 'start-rival');
    await page.addScriptTag({ content: teleport });
    await run(page, 8, 0);
    await shot(page, tag, 'run-rival');
    await ctx.close();
  }
  if (want('run')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page);
    await page.addScriptTag({ content: teleport });
    await run(page, 10, 20261204);
    await shot(page, tag, 'run');
    await page.evaluate(() => window.__zkGame.runner.emit('combo', { n: 18, mult: 1.5, up: true }));
    await sleep(250); await shot(page, tag, 'combo');
    await page.evaluate(() => { const r = window.__zkGame.runner; window.__pin = setInterval(() => { r.coachGap = 4.5; }, 16); });
    await sleep(1500); await shot(page, tag, 'coach');
    await page.evaluate(() => { clearInterval(window.__pin); window.__zkGame.runner.coachGap = 16; });
    await page.evaluate(() => window.__zkGame.runner.startBoost());
    await sleep(1600); await shot(page, tag, 'boost');
    await sleep(6000);
    await page.evaluate(() => { const r = window.__zkGame.runner; r.p.magnetT = 8; r.p.shieldT = 9; });
    await sleep(600); await shot(page, tag, 'powers');
    // событие трассы: ближайшее впереди
    await page.evaluate(() => { const r = window.__zkGame.runner; const e = r.track.events.find((x) => x.d > r.d + 60); if (e) { r.ei = r.track.events.indexOf(e); window.zkTeleport(e.d - 2); } });
    await sleep(900); await shot(page, tag, 'event');
    await page.evaluate(async () => { const { ROUTE } = await import('/src/game/route.js'); window.zkTeleport(ROUTE[1].at - 35); window.__zkGame.runner.clearAhead(80, false); }); // перед першою станцією
    await sleep(2600); await shot(page, tag, 'station');
    await page.evaluate(() => window.__zkGame.runner.pause(true));
    await sleep(600); await shot(page, tag, 'pause');
    await page.evaluate(() => window.__zkGame.runner.pause(false));
    await page.evaluate(() => { window.zkBot.stop(); window.__zkGame.runner.coachGap = 1; });
    await sleep(600); await shot(page, tag, 'caught-moment');
    await sleep(2800); await shot(page, tag, 'end-caught');
    await page.evaluate(() => document.querySelector('#endAch, #endTasks')?.scrollIntoView());
    await sleep(300); await shot(page, tag, 'end-caught-scroll');
    await ctx.close();
  }
  if (want('gained')) { // набрал вес — красный результат
    const { ctx, page } = await open(vp, { dsf });
    await ready(page);
    await run(page, 6, 20261209);
    await page.evaluate(() => { window.zkBot.stop(); const r = window.__zkGame.runner; r.kg = 197.4; r.emitWeight(0); r.coachGap = 1; });
    await sleep(3400); await shot(page, tag, 'end-gained');
    await ctx.close();
  }
  if (want('finish')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page);
    await page.addScriptTag({ content: teleport });
    await run(page, 2, 20261205);
    await page.evaluate(() => { const r = window.__zkGame.runner; r.kg = 128.4; r.time = 245; window.zkTeleport(3400 - 120); r.clearAhead(200, false); });
    await sleep(2000); await shot(page, tag, 'approach');
    await sleep(7000); await shot(page, tag, 'end-finish');
    await ctx.close();
  }
  if (want('nogl')) {
    const { ctx, page } = await open(vp, { dsf, query: '?nogl=1' });
    await sleep(1500); await shot(page, tag, 'nogl');
    await ctx.close();
  }
  if (want('offline')) {
    const { ctx, page } = await open(vp, { dsf });
    await ready(page);
    await ctx.setOffline(true); await page.evaluate(() => dispatchEvent(new Event('offline')));
    await sleep(600); await shot(page, tag, 'offline');
    await ctx.close();
  }
  if (want('reduced')) {
    const { ctx, page } = await open(vp, { dsf, reduced: true });
    await ready(page);
    await run(page, 6, 20261206);
    await shot(page, tag, 'reduced');
    await ctx.close();
  }
}

if (video) {
  // три разных забега: разные сиды и разные участки маршрута (депо, Харків, Київ і міст)
  const runs = [['run1-depot', 77, null], ['run2-kharkiv', 4242, 'Харків'], ['run3-kyiv-bridge', 990011, 'Київ']];
  const dir = `${out}/video`; mkdirSync(dir, { recursive: true });
  for (const [name, seed, at] of runs) {
    const tmp = `${dir}/_${name}`; mkdirSync(tmp, { recursive: true });
    const { ctx, page } = await open({ width: 390, height: 844 }, { record: tmp });
    await ready(page);
    await page.addScriptTag({ content: teleport });
    const t0 = Date.now();
    const d = at && await page.evaluate(async (n) => (await import('/src/game/route.js')).ROUTE.find((s) => s.name === n).at - 10, at);
    await run(page, 16, seed, d || 0);
    console.log(name, 'start offset', ((Date.now() - t0) / 1000 - 16).toFixed(1), 's of', (Date.now() - t0) / 1000);
    const vpath = await page.video().path();
    await ctx.close(); // файл дописується лише після закриття контексту
    renameSync(vpath, `${dir}/${name}.raw.webm`);
  }
}
await browser.close();
console.log('OK', out);
