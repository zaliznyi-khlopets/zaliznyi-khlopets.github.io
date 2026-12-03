// Скриншоты персонажа для критики: node tools/character-shots.mjs <url просмотрщика> <папка> [gpu]
// Пример: node tools/character-shots.mjs http://127.0.0.1:5173/tools/character-viewer.html docs/review/s3/1
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [url, out, gpu] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const SHOTS = [
  // имя, клип, время (с), heavy, камера, размер
  ['face-90', 'Idle', 0.6, 0, 'face', [600, 600]],
  ['face-190', 'Idle', 0.6, 1, 'face', [600, 600]],
  ['hero-190-1440', 'Idle', 0.6, 1, 'hero', [1440, 900]],
  ['hero-90-1440', 'Idle', 0.6, 0, 'hero', [1440, 900]],
  ['front-190', 'Idle', 0.6, 1, 'front', [390, 844]],
  ['front-140', 'Idle', 0.6, 0.5, 'front', [390, 844]],
  ['front-90', 'Idle', 0.6, 0, 'front', [390, 844]],
  ['side-190', 'Idle', 0.6, 1, 'side', [390, 844]],
  ['back-190', 'Idle', 0.6, 1, 'back', [390, 844]],
  ['side-140', 'Idle', 0.6, 0.5, 'side', [390, 844]],
  ['back-140', 'Idle', 0.6, 0.5, 'back', [390, 844]],
  ['run-front-190', 'Run', 0.25, 1, 'front', [390, 844]],
  ['sprint-190', 'Sprint', 0.2, 1, 'hero', [390, 844]],
  ['run-190', 'Run', 0.25, 1, 'hero', [390, 844]],
  ['run-back-140', 'Run', 0.4, 0.5, 'back', [390, 844]],
  ['sprint-90', 'Sprint', 0.2, 0, 'hero', [390, 844]],
  ['jump-140', 'Jump', 0.45, 0.5, 'side', [390, 844]],
  ['slide-140', 'Slide', 0.6, 0.5, 'side', [390, 844]],
  ['strafeL-back', 'StrafeL', 0.2, 0.6, 'back', [390, 844]],
  ['squat-190', 'Squat', 0.6, 1, 'side', [390, 844]],
  ['burpee-plank', 'Burpee', 0.65, 0.7, 'side', [390, 844]],
  ['wave-120', 'Wave', 0.3, 0.3, 'hero', [390, 844]],
  ['celebrate-90', 'Celebrate', 0.25, 0, 'hero', [390, 844]],
  ['caught-160', 'Caught', 1.3, 0.7, 'hero', [390, 844]],
  ['fall-150', 'Fall', 0.5, 0.6, 'side', [390, 844]],
  ['getup-150', 'GetUp', 0.8, 0.6, 'hero', [390, 844]],
  ['sneak-170', 'Sneak', 0.5, 0.8, 'hero', [390, 844]],
  ['eat-170', 'Eat', 0.8, 0.8, 'hero', [390, 844]],
  ['sit-120', 'Sit', 0.5, 0.3, 'hero', [390, 844]],
];
const args = gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
const browser = await chromium.launch({ headless: !gpu, args });
for (const [name, clip, t, h, cam, [w, hgt]] of SHOTS) {
  const page = await browser.newPage({ viewport: { width: w, height: hgt }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${url}?clip=${clip}&heavy=${h}&cam=${cam}&ui=0`);
  await page.waitForFunction(() => window.__viewer?.ready, null, { timeout: 60000 });
  await page.evaluate((t) => { window.__viewer.seek(t); }, t);
  await page.waitForTimeout(150);
  await page.evaluate((t) => { window.__viewer.seek(t); }, t);
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.close();
  console.log(name);
}
await browser.close();
