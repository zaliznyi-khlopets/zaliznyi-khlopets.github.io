// Трасса главного потока при загрузке (×4 CPU): какие события рендера дороже всего. node scripts/trace.mjs [url]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const url = process.argv[2] || 'http://localhost:4173/';
const out = 'docs/review/s1/perf/trace.json';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await browser.startTracing(page, { path: out, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(3000);
await browser.stopTracing();
await browser.close();

const ev = JSON.parse(readFileSync(out, 'utf8')).traceEvents.filter((e) => e.ph === 'X' && e.dur);
const main = ev.filter((e) => e.name === 'RunTask' && e.dur > 50000).sort((a, b) => b.dur - a.dur).slice(0, 5);
for (const t of main) {
  const inside = ev.filter((e) => e.tid === t.tid && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e.name !== 'RunTask');
  const by = new Map();
  for (const e of inside) by.set(e.name, (by.get(e.name) || 0) + e.dur);
  console.log(`task ${(t.dur / 1000).toFixed(0)}ms:`, [...by].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)}`).join(', '));
}
