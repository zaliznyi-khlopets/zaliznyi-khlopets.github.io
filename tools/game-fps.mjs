// Замер fps настоящего забега (автопилот, 3D, HUD, флапы) на аппаратном GPU ноутбука (ANGLE/D3D11).
//   node tools/game-fps.mjs <url игры>
// Без vsync: показывает запас сверх 60. Пишет GPU, средний fps, 95-й и 99-й перцентили кадра, итоговый DPR.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] || 'http://localhost:5173/game/';
// --vsync: как у зрителя (кадр 60 Гц), считает долю пропущенных кадров (> 20 мс). Без флага — без vsync, запас сверх 60.
const vsync = process.argv.includes('--vsync');
const bot = fileURLToPath(new URL('./game-bot.js', import.meta.url));
const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(vsync ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])],
});
const CASES = [['1440×900, DPR 1', { width: 1440, height: 900 }, 1], ['390×844, DPR 2 (телефон)', { width: 390, height: 844 }, 2], ['1920×1080, DPR 1', { width: 1920, height: 1080 }, 1]];
for (const [label, viewport, dsf] of CASES) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: dsf });
  await page.goto(url);
  await page.waitForFunction(() => window.__zkGame?.runner && document.body.dataset.state === 'start', null, { timeout: 60000 });
  await page.addScriptTag({ path: bot });
  const r = await page.evaluate(async () => {
    const g = window.__zkGame, run = g.runner;
    const gl = run.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info');
    run.reset(20261204); document.getElementById('go').click(); window.zkBot.start();
    await new Promise((s) => setTimeout(s, 4000)); // прогрев: шейдеры, первые составы
    const dts = []; let last = performance.now();
    await new Promise((res) => { const f = (t) => { dts.push(t - last); last = t; if (dts.length < 1500) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    dts.shift(); const sorted = [...dts].sort((a, b) => a - b);
    const avg = dts.reduce((a, b) => a + b, 0) / dts.length;
    const info = run.renderer.info.render;
    return {
      gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?', fps: +(1000 / avg).toFixed(1),
      p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1), p99: +sorted[Math.floor(sorted.length * 0.99)].toFixed(1),
      dropped: +(dts.filter((t) => t > 20).length / dts.length * 100).toFixed(1) + '%', dpr: run.dpr, calls: info.calls, tris: info.triangles, state: run.state, d: Math.round(run.d),
    };
  });
  console.log(label.padEnd(26), JSON.stringify(r));
  await page.close();
}
await browser.close();
