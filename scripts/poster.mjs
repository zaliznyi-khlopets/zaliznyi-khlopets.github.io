// Постер первого экрана = кадр живой 3D-сцены (тот же кадр, с которого она стартует): node scripts/poster.mjs [url]
// Пересобирать после правок сцены перрона или Кирилла. Пишет public/poster/platform-{portrait,landscape}.webp.
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:4173/';
const SIZES = { portrait: [860, 1100], landscape: [1920, 960] }; // portrait < 0.8 — как в platform.js; высота ≤ 1100 (max-height героя)
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ args }).catch(() => chromium.launch({ channel: 'chrome', args }));
for (const [name, [w, h]] of Object.entries(SIZES)) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto(`${url}?poster`, { waitUntil: 'load', timeout: 60000 });
  // только сцена: без интерфейса и без затемнения снизу (оно живое, поверх и постера, и сцены)
  await page.addStyleTag({ content: '.hero > :not(.hero__canvas), .topbar, .hero::after { display: none !important } .hero__canvas { transition: none !important }' });
  await page.keyboard.press('Shift'); // 3D стартует по первому взаимодействию
  await page.waitForSelector('[data-scene][data-ready]', { timeout: 120000 });
  await page.waitForTimeout(1500);
  const png = await page.locator('[data-scene] canvas').screenshot();
  const webp = await page.evaluate(async ([b64, q]) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', q).split(',')[1];
  }, [png.toString('base64'), 0.7]);
  const { writeFileSync, mkdirSync } = await import('node:fs');
  mkdirSync('public/poster', { recursive: true });
  writeFileSync(`public/poster/platform-${name}.webp`, Buffer.from(webp, 'base64'));
  console.log(name, w, h, Math.round(webp.length * 0.75 / 1024), 'KB');
  await page.close();
}
await browser.close();
