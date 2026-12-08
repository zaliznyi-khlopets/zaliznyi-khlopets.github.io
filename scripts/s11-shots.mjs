// s11: кадри блока «Поповнити банку» і перевірка копіювання / прогнозу / гри.
//   node scripts/s11-shots.mjs [base=http://localhost:4791] [out=docs/review/s11] [--only=home,vote,game]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const [base = 'http://localhost:4791', out = 'docs/review/s11'] = args;
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const want = (k) => !only.length || only.includes(k);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const VPS = [['390', { width: 390, height: 844 }, 2], ['1440', { width: 1440, height: 900 }, 1]];
const log = (o) => console.log(JSON.stringify(o));

async function ctx(vp, dsf) {
  const c = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf, isMobile: vp.width < 800, hasTouch: vp.width < 800, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await c.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  return { c, page, errs };
}
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });

for (const [tag, vp, dsf] of VPS) {
  if (want('home')) {
    const { c, page, errs } = await ctx(vp, dsf);
    await page.goto(`${base}/?mock=1`);
    await page.waitForTimeout(2500);
    await page.evaluate(() => document.querySelector('#banka').scrollIntoView({ behavior: 'instant', block: 'center' }));
    await page.waitForTimeout(1500);
    await shot(page, `home-jar-${tag}`);
    const lead = await page.evaluate(() => document.querySelector('#marshrut .lead').textContent.replace(/\s+/g, ' ').trim());
    await page.click('[data-card-open="jar"]');
    await page.waitForSelector('dialog.card-sheet[open]');
    await page.waitForTimeout(400);
    await shot(page, `card-${tag}`);
    await page.click('[data-card-copy]');
    await page.waitForTimeout(250);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    await shot(page, `card-copied-${tag}`);
    log({ tag, test: 'home', lead, clip, toast: await page.textContent('[data-card-toast]'), errors: errs });
    await c.close();
  }

  if (want('vote')) {
    const { c, page, errs } = await ctx(vp, dsf);
    await page.goto(`${base}/?mock=1`);
    await page.waitForTimeout(2000);
    await page.evaluate(() => document.querySelector('[data-forecast-submit]').scrollIntoView({ behavior: 'instant', block: 'center' }));
    await page.waitForTimeout(800);
    const y0 = await page.evaluate(() => scrollY);
    await page.click('[data-forecast-submit]');
    await page.waitForSelector('[data-forecast-done]:not([hidden])');
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({ y: scrollY, btn: Math.round(document.querySelector('[data-card-open="forecast"]').getBoundingClientRect().top) }));
    await shot(page, `vote-done-${tag}`);
    await page.click('[data-card-open="forecast"]');
    await page.waitForSelector('dialog.card-sheet[open]');
    await page.waitForTimeout(400);
    await shot(page, `vote-card-${tag}`);
    log({ tag, test: 'vote', scrollBefore: y0, scrollAfter: r.y, buttonTop: r.btn, viewport: vp.height, dialog: true, errors: errs });
    await c.close();
  }

  if (want('game')) {
    const { c, page, errs } = await ctx(vp, dsf);
    await page.goto(`${base}/game/?mock=1`);
    await page.waitForFunction(() => window.__zkGame?.runner && document.body.dataset.state === 'start', null, { timeout: 120000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => document.getElementById('go').click());
    await page.waitForFunction(() => window.__zkGame.runner.state === 'run', null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__zkGame.runner.pause(true));
    await page.waitForTimeout(500);
    await shot(page, `game-pause-${tag}`);
    await page.click('#pause [data-card-open]');
    await page.waitForSelector('dialog.card-sheet[open]');
    await page.waitForTimeout(400);
    await shot(page, `game-pause-card-${tag}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const stillPaused = await page.evaluate(() => window.__zkGame.runner.paused && document.body.dataset.state === 'pause');
    await page.click('#resume');
    await page.evaluate(() => window.__zkGame.runner.caught());
    await page.waitForFunction(() => document.body.dataset.state === 'end', null, { timeout: 15000 });
    await page.waitForTimeout(1200);
    await shot(page, `game-end-${tag}`);
    await page.click('#end [data-card-open]');
    await page.waitForSelector('dialog.card-sheet[open]');
    await page.waitForTimeout(400);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const endKept = await page.evaluate(() => document.body.dataset.state === 'end');
    await shot(page, `game-end-card-${tag}`);
    log({ tag, test: 'game', escapeKeepsPause: stillPaused, enterKeepsEnd: endKept, errors: errs });
    await c.close();
  }
}
await browser.close();
