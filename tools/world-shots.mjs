// Кадры мира по городам (S5-W): подъезд к каждой станции маршрута на 390×844 (DPR 2) и 1440×900, аппаратный GPU.
//   node tools/world-shots.mjs <url игры> <папка> [--only=0,2] [--ahead=140] [--sizes=390,1440]
// Автопилот ведёт забег; перед кадром — телепорт за `ahead` м до станции, препятствия убраны, свет города включён сразу.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { ROUTE } from '../src/game/route.js';

const args = process.argv.slice(2);
const [url = 'http://localhost:5175/game/', out = 'docs/review/s5w/shots'] = args.filter((a) => !a.startsWith('--'));
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=')[1];
const only = opt('only', '').split(',').filter(Boolean).map(Number);
const ahead = +opt('ahead', 140);
const sizes = opt('sizes', '390,1440').split(',');
mkdirSync(out, { recursive: true });
const bot = fileURLToPath(new URL('./game-bot.js', import.meta.url));
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const VP = { 390: [{ width: 390, height: 844 }, 2], 1440: [{ width: 1440, height: 900 }, 1] };
const slug = (s) => ({ 'Лозова': 'lozova', 'Харків': 'kharkiv', 'Полтава': 'poltava', 'Київ': 'kyiv', 'Нове життя': 'nove' }[s] || s);

for (const tag of sizes) {
  const [viewport, dsf] = VP[tag];
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dsf, hasTouch: viewport.width < 800, isMobile: viewport.width < 800 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__zkGame?.runner && document.body.dataset.state === 'start', null, { timeout: 60000 });
  await page.addScriptTag({ path: bot });
  await page.evaluate(() => { document.getElementById('go').click(); window.zkBot.start(); });
  await page.waitForTimeout(3000);
  for (let i = 0; i < ROUTE.length; i++) {
    if (only.length && !only.includes(i)) continue;
    const at = ROUTE[i].at, d = Math.max(4, at - ahead);
    await page.evaluate(({ d, i, at }) => {
      const r = window.__zkGame.runner;
      r.obstacles.forEach((o) => r.freeObstacle(o)); r.obstacles = []; r.pickups.forEach((p) => r.freePickup(p)); r.pickups = [];
      r.d = d; r.gen.spans = []; r.gen.nextD = d + 60; r.stationNext = Math.max(1, i); r.coachGap = 16;
      if (i > 0) r.world.station(i, r.park);
    }, { d, i, at });
    await page.waitForTimeout(2600); // догрузка GLB города, переход света, стриминг коридора
    await page.screenshot({ path: `${out}/${tag}-${i}-${slug(ROUTE[i].name)}.png` });
  }
  const info = await page.evaluate(() => { const i = window.__zkGame.runner.renderer.info.render; return { calls: i.calls, tris: i.triangles }; });
  console.log(tag, JSON.stringify(info));
  await ctx.close();
}
await browser.close();
console.log('OK', out);
