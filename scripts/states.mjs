// Снимки состояний для ревью (craft-states): node scripts/states.mjs <baseUrl> <outdir>
import { chromium } from 'playwright';
const [base = 'http://localhost:5173/', dir = 'docs/review/s1/states'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctxOpts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const errors = [];

async function open(q, fn, opts = {}) {
  const ctx = await browser.newContext({ ...ctxOpts, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  await page.goto(base + q, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  await fn(page, ctx);
  await ctx.close();
}
const at = async (page, sel, off = 70) => { await page.locator(sel).first().evaluate((n, o) => scrollTo(0, n.getBoundingClientRect().top + scrollY - o), off); await page.waitForTimeout(2200); };
const shot = (page, name) => page.screenshot({ path: `${dir}/${name}.png` });

// 1. Загрузка (медленная сеть): табло с прочерками
await open('?mock=slow&no3d', async (p) => { await p.waitForTimeout(200); await shot(p, '01-loading-hero'); await at(p, '[data-crowd]'); await shot(p, '02-loading-crowd'); });
// 2. Только старт: пустые табло, гистограмма, рекорды
await open('?mock=start&no3d', async (p) => {
  await p.waitForTimeout(2500); await shot(p, '03-start-hero');
  await at(p, '#tablo'); await shot(p, '04-start-tablo');
  await at(p, '[data-crowd]'); await shot(p, '05-start-crowd');
  await at(p, '#rekordy'); await p.waitForTimeout(1200); await shot(p, '06-start-records');
});
// 3. Ошибка сети
await open('?mock=error&no3d', async (p) => {
  await p.waitForTimeout(2000); await shot(p, '07-error-hero');
  await at(p, '#tablo'); await shot(p, '08-error-tablo');
  await at(p, '[data-crowd]'); await shot(p, '09-error-crowd');
  await at(p, '#prognoz'); await p.locator('[data-forecast-submit]').click(); await p.waitForTimeout(1500); await at(p, '[data-forecast-submit]', 420); await shot(p, '10-error-submit');
  await at(p, '#rekordy'); await p.waitForTimeout(1200); await shot(p, '11-error-records');
});
// 4. Отправка прогноза + длинный ник + картинка для сторис
await open('?mock=full&no3d', async (p) => {
  await at(p, '#prognoz');
  await p.locator('[data-forecast-range]').fill('104');
  await p.locator('[data-forecast-nick]').fill('Дуже_довгий_нік_20');
  await shot(p, '12-forecast-filled');
  await p.locator('[data-forecast-submit]').click(); await p.waitForTimeout(250); await shot(p, '13-forecast-sending');
  await p.waitForTimeout(1800); await at(p, '#prognoz'); await shot(p, '14-forecast-done');
  await at(p, '[data-crowd]'); await shot(p, '15-crowd-mine');
  await p.locator('[data-story="forecast"]').click(); await p.waitForTimeout(1800); await shot(p, '16-story-forecast-sheet');
  const src = await p.locator('[data-sheet-img]').getAttribute('src');
  const b64 = await p.evaluate(async (u) => { const b = await (await fetch(u)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }, src);
  (await import('node:fs')).writeFileSync(`${dir}/17-story-forecast.png`, Buffer.from(b64.split(',')[1], 'base64'));
  await p.keyboard.press('Escape');
  await at(p, '#tablo'); await p.locator('[data-story="board"]').click();
  await p.waitForFunction((old) => document.querySelector('[data-sheet-img]').src !== old && document.querySelector('[data-sheet]').open, src, { timeout: 15000 });
  await p.waitForTimeout(600); await shot(p, '16b-story-board-sheet');
  const src2 = await p.locator('[data-sheet-img]').getAttribute('src');
  const b2 = await p.evaluate(async (u) => { const b = await (await fetch(u)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }, src2);
  (await import('node:fs')).writeFileSync(`${dir}/18-story-board.png`, Buffer.from(b2.split(',')[1], 'base64'));
});
// 5. Мат в нике → ошибка поля
await open('?mock=full&no3d', async (p) => {
  await at(p, '#prognoz'); await p.locator('[data-forecast-nick]').fill('бля_фан'); await p.locator('[data-forecast-submit]').click();
  await p.waitForTimeout(1500); await at(p, '[data-forecast-nick]', 380); await shot(p, '19-forecast-nick-error');
});
// 6. Касса закрыта (финал начался), 10 000 прогнозов
await open('?mock=closed&no3d', async (p) => { await p.waitForTimeout(1500); await shot(p, '20-closed-hero'); await at(p, '#prognoz'); await shot(p, '21-closed-forecast'); });
await open('?mock=many&no3d', async (p) => { await at(p, '[data-crowd]'); await shot(p, '22-many-crowd'); await at(p, '#rekordy'); await p.waitForTimeout(1200); await shot(p, '23-many-records'); });
// 6b. Ночь финала: итог раскрыт, топ-10 и место этого телефона
await open('?mock=final&no3d', async (p) => { await at(p, '#prognoz'); await p.waitForTimeout(800); await shot(p, '21b-finale-result'); await at(p, '[data-forecast-closed] .finale', 200); await shot(p, '21c-finale-top'); });
// 6c. Живой ник: проверка сервером по паузе
await open('?mock=full&no3d', async (p) => { await at(p, '#prognoz'); await p.locator('[data-forecast-nick]').fill('бля_фан'); await p.waitForTimeout(1500); await at(p, '[data-forecast-nick]', 380); await shot(p, '19b-nick-live-check'); });
// 7. Уменьшенное движение
await open('?mock=full&no3d', async (p) => { await p.waitForTimeout(800); await shot(p, '24-reduced-motion-hero'); }, { reducedMotion: 'reduce' });
// 8. Узкий экран 360 и низкий 360×640
await open('?mock=full&no3d', async (p) => { await p.waitForTimeout(2500); await shot(p, '25-360x640-hero'); }, { viewport: { width: 360, height: 640 } });
// 9. Страница игры
await open('game/', async (p) => { await p.waitForTimeout(4500); await shot(p, '26-game-soon'); });

await browser.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ok, no page errors');
