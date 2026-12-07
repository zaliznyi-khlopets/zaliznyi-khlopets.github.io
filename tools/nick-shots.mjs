// Кадри растяжок з ніками у звичайному забігу (автопилот, звичайна камера): 3 і 60 пасажирів, 390×844 і 1440×900.
//   node tools/nick-shots.mjs <url гри> <папка>
// На растяжку три кадри: за 50, 40 і 28 м попереду Кирила (far/mid/near) — де нік читається і що на підльоті портал гасне до HUD.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const [url = 'http://localhost:5191/game/', out = 'docs/review/s7'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const bot = fileURLToPath(new URL('./game-bot.js', import.meta.url));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const pax of [3, 60]) for (const [tag, vp, dsf] of [['390', { width: 390, height: 844 }, 2], ['1440', { width: 1440, height: 900 }, 1]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf, hasTouch: vp.width < 800, isMobile: vp.width < 800 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await page.goto(`${url}?mock=full&pax=${pax}`);
  await page.waitForFunction(() => window.__zkGame?.runner && window.__zkGame.boards && document.body.dataset.state === 'start', null, { timeout: 90000 });
  await sleep(1000);
  await page.addScriptTag({ path: bot });
  await page.evaluate(() => { window.__zkGame.runner.reset(20261204); document.getElementById('go').click(); window.zkBot.start(); });
  let done = -1;
  for (let i = 1; i <= 2; i++) {
    const b = await page.waitForFunction((done) => window.__zkGame.boards.live.find((x) => x.at > done), done, { timeout: 30000 }).then((h) => h.jsonValue());
    let ok = true;
    for (const [far, ahead] of [['far', 50], ['mid', 40], ['near', 28]]) {
      ok = await page.waitForFunction(([at, ahead]) => window.__zkGame.runner.d >= at - ahead || ['dead', 'finish'].includes(window.__zkGame.runner.state), [b.at, ahead], { timeout: 90000, polling: 'raf' })
        .then(() => page.evaluate(() => window.__zkGame.runner.state === 'run'));
      if (!ok) { console.log(pax, tag, 'забіг скінчився до растяжки', b); break; }
      await page.screenshot({ path: `${out}/pax${pax}-${tag}-${i}-${far}.png` });
      console.log(pax, tag, i, far, JSON.stringify(b), 'd=', await page.evaluate(() => Math.round(window.__zkGame.runner.d)));
    }
    if (!ok) break;
    done = b.at;
  }
  await ctx.close();
}
await browser.close();
