// Кадры экрана на каждом блоке (как видит человек): node scripts/views.mjs <url> <outdir> <width> [prefix]
import { chromium } from 'playwright';
const [url, dir, width = '390', prefix = ''] = process.argv.slice(2);
const w = Number(width), mobile = w < 800;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: w, height: mobile ? 844 : 900 }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(1200);
const ids = ['tablo', 'prognoz', 'crowd', 'gra', 'rekordy', 'pidtrymka', 'footer'];
for (const id of ids) {
  const sel = id === 'crowd' ? '[data-crowd]' : id === 'footer' ? 'footer' : '#' + id;
  const el = page.locator(sel);
  if (!(await el.count()) || !(await el.isVisible())) continue;
  await el.evaluate((n) => window.scrollTo(0, n.getBoundingClientRect().top + scrollY - 70));
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${dir}/${prefix}${id}-${w}.png` });
}
await browser.close(); console.log('ok');
