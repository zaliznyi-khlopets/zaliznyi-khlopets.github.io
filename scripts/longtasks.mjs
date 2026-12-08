// Длинные задачи главного потока при загрузке (×4 CPU, телефон): когда, сколько и из чего.
// node scripts/longtasks.mjs <url> [ms=8000] — для разбора TBT, которого Lighthouse не может приписать скрипту.
import { chromium } from 'playwright';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url = 'http://localhost:4173/', ms = '8000'] = process.argv.slice(2);
const out = join(mkdtempSync(join(tmpdir(), 'zk-')), 'trace.json');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await browser.startTracing(page, { path: out, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'blink', 'loading'] });
if (process.env.BLOCK) await page.route(new RegExp(process.env.BLOCK), (r) => r.abort());
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(Number(ms));
await browser.stopTracing();
await browser.close();
console.log('wall', Date.now() - t0, 'ms');

const all = JSON.parse(readFileSync(out, 'utf8')).traceEvents;
const ev = all.filter((e) => e.ph === 'X' && e.dur);
const nav = all.find((e) => e.name === 'navigationStart')?.ts ?? ev[0].ts;
const tasks = ev.filter((e) => e.name === 'RunTask' && e.dur > 50000).sort((a, b) => a.ts - b.ts);
let tbt = 0;
for (const t of tasks) {
  tbt += t.dur / 1000 - 50;
  const inside = ev.filter((e) => e.tid === t.tid && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e.name !== 'RunTask');
  const by = new Map();
  for (const e of inside) {
    const k = e.name === 'FunctionCall' || e.name === 'EvaluateScript' || e.name === 'v8.evaluateModule'
      ? `${e.name}(${(e.args?.data?.url || e.args?.data?.functionName || '').split('/').pop()}:${e.args?.data?.functionName || ''})` : e.name;
    by.set(k, Math.max(by.get(k) || 0, 0) + e.dur);
  }
  console.log(`@${((t.ts - nav) / 1000).toFixed(0)}ms ${(t.dur / 1000).toFixed(0)}ms:`, [...by].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)}`).join(', '));
}
console.log('sum(task-50ms) ≈', Math.round(tbt), 'ms (грубо, без окна FCP–TTI)');
