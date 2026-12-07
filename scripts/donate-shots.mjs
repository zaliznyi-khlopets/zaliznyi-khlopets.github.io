// Кадри «Маршрут до фіналу» і «Квиток на потяг» для ревʼю: node scripts/donate-shots.mjs <baseUrl> <outdir>
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const [base = 'http://localhost:5187/', dir = 'docs/review/donate'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const mobile = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const errors = [];

async function open(q, fn, { opts = mobile, storage } = {}) {
  const ctx = await browser.newContext(opts);
  if (storage) await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, storage);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${q}: console ${m.text()}`); });
  await page.goto(base + q, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await fn(page);
  await ctx.close();
}
const at = async (page, sel, off = 70) => { await page.locator(sel).first().evaluate((n, o) => scrollTo(0, n.getBoundingClientRect().top + scrollY - o), off); await page.waitForTimeout(2200); };
const shot = (page, name, full) => page.screenshot({ path: `${dir}/${name}.png`, fullPage: !!full });
const saveBlob = async (page, sel, name) => {
  const src = await page.locator(sel).getAttribute('src');
  const b64 = await page.evaluate(async (u) => { const b = await (await fetch(u)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }, src);
  writeFileSync(`${dir}/${name}.png`, Buffer.from(b64.split(',')[1], 'base64'));
};
const sectionShot = (page, name) => page.locator('#marshrut').screenshot({ path: `${dir}/${name}.png` });

// 1. Повний стан: сума, карта, пасажири, посадка
await open('?mock=full&no3d', async (p) => {
  await at(p, '#marshrut'); await shot(p, '01-route-mobile');
  await at(p, '[data-tmap]'); await shot(p, '02-route-map-mobile');
  await at(p, '[data-pax]'); await shot(p, '03-route-pax-mobile');
  await sectionShot(p, '04-route-section-full-mobile');
  await at(p, '#marshrut');
  await p.locator('[data-board-open]').click(); await p.waitForTimeout(700); await shot(p, '05-board-form');
  await p.locator('[data-board-nick]').fill('хуйло'); await p.locator('[data-board-submit]').click(); await p.waitForTimeout(900); await shot(p, '06-board-nick-rejected');
  await p.locator('[data-board-nick]').fill('lozova_fan'); await p.locator('[data-board-submit]').click(); await p.waitForTimeout(2600); await shot(p, '07-board-code');
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await at(p, '[data-myticket]', 200); await shot(p, '08-myticket-waiting');
  await at(p, '#rekordy'); await p.waitForTimeout(1200); await shot(p, '09-records-honor');
  await at(p, '#prognoz'); await p.locator('[data-forecast-submit]').click(); await p.waitForTimeout(2200); await at(p, '[data-forecast-done]', 200); await shot(p, '10-forecast-route-line');
  await at(p, '.footer'); await shot(p, '11-footer-link');
});
// 2. Квиток видано: картка і сторіс
await open('?mock=full&no3d&ticket=boarded&tier=wagon', async (p) => {
  await p.waitForTimeout(1500);
  await at(p, '[data-myticket]', 120); await shot(p, '12-myticket-boarded');
  await p.locator('[data-story="pass"]').click(); await p.waitForTimeout(2200); await shot(p, '13-pass-sheet');
  await saveBlob(p, '[data-sheet-img]', '14-pass-story-1080x1920');
}, { storage: { 'zk:ticket': { code: 'ЗХ-4821', nick: 'lozova_fan', status: 'waiting' } } });
// 3. Старт: 0 ₴, без пасажирів, банка ще не підключена; донат замалий
await open('?mock=start&no3d&ticket=small', async (p) => { await at(p, '#marshrut'); await sectionShot(p, '15-route-start-mobile'); },
  { storage: { 'zk:ticket': { code: 'ЗХ-4821', nick: 'lozova_fan', status: 'waiting' } } });
// 4. Помилка мережі, багато пасажирів, усе відкрито
await open('?mock=error&no3d', async (p) => { await at(p, '#marshrut'); await shot(p, '16-route-error-mobile'); });
await open('?mock=many&no3d', async (p) => { await at(p, '[data-pax]'); await shot(p, '17-route-many-pax'); });
await open('?mock=final&no3d', async (p) => { await at(p, '#marshrut'); await sectionShot(p, '18-route-goal-reached'); });
// 5. Десктоп
await open('?mock=full&no3d', async (p) => { await at(p, '#marshrut', 0); await shot(p, '19-route-desktop'); await sectionShot(p, '20-route-section-desktop'); },
  { opts: { viewport: { width: 1440, height: 900 } } });
// 6. Живі дані без MONO_TOKEN (сайт не ламається)
await open('?no3d', async (p) => { await at(p, '#marshrut'); await p.locator('[data-route-state]').filter({ hasText: 'Наживо' }).waitFor({ timeout: 15000 }); await p.waitForTimeout(2500); await shot(p, '21-route-live-no-token'); });

await browser.close();
console.log(errors.length ? `ПОМИЛКИ:\n${errors.join('\n')}` : 'без помилок у консолі');
