// Кадры просмотрщика парка (tools/train-viewer.html) на аппаратном GPU: для ревью моделей и docs/TRAINS.md.
//   node tools/viewer-shots.mjs <base url> <папка> <model[@cam]> [model[@cam] ...]
//   пример: node tools/viewer-shots.mjs http://localhost:5175 docs/review/s5w/trains consist:tarpan@three chs4@front
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [base, out, ...list] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
for (const item of list) {
  const [model, cam = 'three'] = item.split('@');
  await p.goto(`${base}/tools/train-viewer.html?model=${encodeURIComponent(model)}&cam=${cam}&kirill=1&ui=0`);
  await p.waitForFunction(() => !document.body.textContent.includes('Завантажую'), null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${out}/${model.replace(':', '-')}-${cam}.png` });
}
await b.close();
console.log('OK', out);
