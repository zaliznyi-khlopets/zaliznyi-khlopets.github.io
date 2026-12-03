// Проходимость трасс «Рейса дня»: автопилот (tools/game-bot.js) бежит N seed'ов без отрисовки и пишет, где разбился.
//   node tools/game-sweep.mjs <url игры> [кол-во дней, по умолчанию 20] [первый seed]
// Разбился ≠ трасса непроходима (бот не идеален), но повторяющиеся места — повод смотреть генератор.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] || 'http://localhost:5173/game/';
const n = Number(process.argv[3] || 20);
const first = Number(process.argv[4] || 20261204);
const seeds = Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(2026, 11, 4 + i)); return Number(d.toISOString().slice(0, 10).replaceAll('-', '')); });
if (process.argv[4]) seeds[0] = first;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(url);
await page.waitForFunction(() => window.__zkGame?.runner, null, { timeout: 60000 });
await page.addScriptTag({ path: fileURLToPath(new URL('./game-bot.js', import.meta.url)) });
let finished = 0;
const rows = [];
for (const seed of seeds) {
  const [r] = await page.evaluate((s) => window.zkBot.sweep([s], 400), seed);
  rows.push(r);
  if (r.reason === 'finish') finished++;
  console.log(`${r.seed} ${r.reason.padEnd(8)} ${String(r.distance).padStart(5)} м ${String(r.time).padStart(4)} с  −${r.kg} кг  полезн ${r.stats.good} вредн ${r.stats.bad} силы ${r.stats.powers}${r.crash ? `  ← ${r.crash.obstacle} L${r.crash.lane} y${r.crash.y} | ${r.crash.near.join(' · ')}` : ''}`);
}
console.log(`ИТОГО: финиш ${finished}/${seeds.length}, средняя дистанция ${Math.round(rows.reduce((s, r) => s + r.distance, 0) / rows.length)} м, средний сброс ${(rows.reduce((s, r) => s + r.kg, 0) / rows.length).toFixed(1)} кг`);
await browser.close();
