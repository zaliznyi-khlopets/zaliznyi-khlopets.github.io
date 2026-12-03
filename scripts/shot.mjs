// Скриншоты страниц на 390×844 и 1440×900: node scripts/shot.mjs <url> <out-prefix> [waitMs] [fullPage]
import { chromium } from 'playwright';

const [url, out, wait = '2500', full = ''] = process.argv.slice(2);
if (!url || !out) { console.error('usage: shot.mjs <url> <out-prefix> [waitMs] [full]'); process.exit(1); }

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [w, h, mobile] of [[390, 844, true], [1440, 900, false]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && console.error('console', m.text()));
  await page.goto(url, { waitUntil: 'load', timeout: 60000 }).catch((e) => console.error('goto', e.message));
  await page.mouse.move(5, 5); // 3D стартует по первому взаимодействию
  await page.waitForTimeout(Number(wait));
  await page.screenshot({ path: `${out}-${w}.png`, fullPage: !!full });
  await page.close();
}
await browser.close();
console.log('ok', out);
