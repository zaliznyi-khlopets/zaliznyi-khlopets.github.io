// Скриншоты отдельных блоков: node scripts/sections.mjs <url> <outdir> <width> [prefix]
import { chromium } from 'playwright';
const [url, dir, width = '390', prefix = ''] = process.argv.slice(2);
const w = Number(width), mobile = w < 800;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: w, height: mobile ? 844 : 900 }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(1200);
for (const id of ['tablo', 'prognoz', 'gra', 'rekordy', 'pidtrymka']) {
  const el = page.locator('#' + id);
  if (!(await el.isVisible())) continue;
  await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(2600);
  await el.screenshot({ path: `${dir}/${prefix}${id}-${w}.png` });
}
await page.locator('footer').screenshot({ path: `${dir}/${prefix}footer-${w}.png` });
await browser.close(); console.log('ok');
