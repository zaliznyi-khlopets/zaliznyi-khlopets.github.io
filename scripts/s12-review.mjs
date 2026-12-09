// Автоматичний візуальний огляд S12 (390×844 і 1440×900): головна, старт гри, 5 кадрів катсцени, геймплей з частинками й підказкою свайпу.
// node scripts/s12-review.mjs [http://127.0.0.1:4173]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const cutOnly = process.argv.includes('--cut');
const base = process.argv.find((a) => a.startsWith('http')) || 'http://127.0.0.1:4173';
const OUT = 'docs/review/s12';
mkdirSync(OUT, { recursive: true });

const swArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] })
  .catch(() => chromium.launch({ channel: 'chrome', args: swArgs }));
const errors = [];

for (const [tag, vp] of [['390', [390, 844]], ['1440', [1440, 900]]]) {
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: 1, hasTouch: vp[0] < 600 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));

  if (!cutOnly) {
    await page.goto(`${base}/?mock=full`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}/home-${tag}.png` });
    console.log(`saved home-${tag}`);

    await page.goto(`${base}/game/`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/game-start-${tag}.png` });
    console.log(`saved game-start-${tag}`);

    if (tag === '390') {
      await page.click('#go');
      await page.waitForTimeout(1400);
      await page.evaluate(() => window.__zkGame?.runner?.burst(0, 1.2, -window.__zkGame.runner.d, 0x35e08b, 20, 3.4, 4.2));
      await page.waitForTimeout(120);
      await page.screenshot({ path: `${OUT}/game-run-390.png` });
      console.log('saved game-run-390');
    }
  }

  for (const t of [1.1, 3.0, 4.9, 6.9, 8.8]) {
    await page.goto(`${base}/game/?intro=1&cutT=${t}`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
    await page.click('#go');
    await page.waitForSelector('.cut[data-on]', { timeout: 15000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${OUT}/cut-${tag}-t${String(t).replace('.', '_')}.png` });
    console.log(`saved cut-${tag}-t${String(t).replace('.', '_')}`);
  }
  await ctx.close();
}

await browser.close();
if (errors.length) { console.error('PAGE ERRORS:', errors); process.exitCode = 1; }
else console.log('ALL S12 SHOTS CLEAN, 0 ERRORS');
