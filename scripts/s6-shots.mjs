// Кадры главной для ревью s6: первый экран до 3D и через 1,5 / 6 с после старта, подвал свёрнут/раскрыт.
// node scripts/s6-shots.mjs <url> <out-prefix>
import { chromium } from 'playwright';

const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [w, h, mobile] of [[390, 844, true], [1440, 900, false]].filter(([w]) => !process.env.W || String(w) === process.env.W)) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}-${w}-1-load.png` });
  await page.keyboard.press('Shift'); // старт 3D
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}-${w}-2-3d-early.png` });
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${out}-${w}-3-3d.png` });
  const footer = page.locator('[data-footer]');
  await footer.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await footer.screenshot({ path: `${out}-${w}-4-footer.png` });
  const toggle = page.locator('[data-avenue-toggle]');
  if (await toggle.count()) {
    await toggle.click();
    await page.waitForTimeout(900);
    await footer.screenshot({ path: `${out}-${w}-5-footer-open.png` });
  }
  await page.close();
}
await browser.close();
console.log('ok', out);
