// 60 с забега автопилотом: ошибки консоли, все узлы park.glb из main на месте, дистанция.
//   node tools/game-soak.mjs <url игры>
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const url = process.argv[2] || 'http://localhost:5173/game/', bot = fileURLToPath(new URL('./game-bot.js', import.meta.url)), repo = fileURLToPath(new URL('..', import.meta.url));
// узлы старого park.glb из main
const buf = execSync('git show main:public/models/trains/park.glb', { cwd: repo, maxBuffer: 1 << 26, encoding: 'buffer' });
const jl = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
const old = json.nodes.filter((n) => n.name && !n.name.includes('.')).map((n) => n.name);
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
await page.goto(url);
await page.waitForFunction(() => window.__zkGame?.runner && document.body.dataset.state === 'start', null, { timeout: 60000 });
await page.addScriptTag({ path: bot });
const r = await page.evaluate(async (old) => {
  const run = window.__zkGame.runner;
  const missing = old.filter((n) => !run.park.models[n]);
  run.reset(20261205); document.getElementById('go').click(); window.zkBot.start();
  let maxD = 0, states = new Set(), frames = 0;
  const t0 = performance.now();
  await new Promise((res) => { const f = () => { frames++; maxD = Math.max(maxD, run.d); states.add(run.state); if (performance.now() - t0 < 60000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  return { oldNodes: old.length, missing, maxD: Math.round(maxD), states: [...states], fps: +(frames / 60).toFixed(1), stationIdx: run.world.stationIdx, chunks: run.world.chunks.size };
}, old);
console.log(JSON.stringify(r));
console.log('errors/warnings:', errors.length); for (const e of errors.slice(0, 20)) console.log('  ', e);
await browser.close();
