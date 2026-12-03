// Замер fps просмотрщика на реальном GPU (окно Chromium, ANGLE/D3D11): node tools/character-fps.mjs <url просмотрщика>
import { chromium } from 'playwright';

const url = process.argv[2];
const browser = await chromium.launch({
  // headless, но на аппаратном GPU (ANGLE/D3D11) и без vsync: fps показывает запас сверх 60
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
});
const CASES = [
  ['Run, 190 кг, 1440×900', 'Run', 1, [1440, 900]],
  ['Run, 90 кг, 1440×900', 'Run', 0, [1440, 900]],
  ['Run, 140 кг, телефон 390×844', 'Run', 0.5, [390, 844]],
  ['Burpee, 190 кг, 1440×900', 'Burpee', 1, [1440, 900]],
];
for (const [label, clip, h, [w, hh]] of CASES) {
  const page = await browser.newPage({ viewport: { width: w, height: hh } });
  await page.goto(`${url}?clip=${clip}&heavy=${h}`);
  await page.waitForFunction(() => window.__viewer?.ready, null, { timeout: 60000 });
  const r = await page.evaluate(async () => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    await new Promise((s) => setTimeout(s, 2000)); // прогрев: шейдеры, тени
    const dts = []; let last = performance.now();
    await new Promise((res) => { const f = (t) => { dts.push(t - last); last = t; if (dts.length < 600) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    dts.shift(); dts.sort((a, b) => a - b);
    const avg = dts.reduce((a, b) => a + b, 0) / dts.length;
    return { gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?', fps: +(1000 / avg).toFixed(1), p95ms: +dts[Math.floor(dts.length * 0.95)].toFixed(1), dpr: devicePixelRatio };
  });
  console.log(label, JSON.stringify(r));
  await page.close();
}
await browser.close();
