// Полная страница с прокруткой (чтобы сработали появления): node scripts/fullpage.mjs <url> <out> [width]
import { chromium } from 'playwright';
const [url, out, width = '390'] = process.argv.slice(2);
const w = Number(width), mobile = w < 800;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: w, height: mobile ? 844 : 900 }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(1500);
const h = await page.evaluate(() => document.documentElement.scrollHeight);
for (let y = 0; y < h; y += 400) { await page.evaluate((y) => scrollTo(0, y), y); await page.waitForTimeout(250); }
await page.waitForTimeout(2500);
await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(400);
await page.screenshot({ path: out, fullPage: true });
await browser.close(); console.log('ok', out);
