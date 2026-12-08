// CPU-профиль загрузки страницы: самые дорогие функции (self и inclusive) с файлом и строкой.
// node scripts/cpuprofile.mjs <url> [ms=15000] [throttle=1] — лучше против `vite` dev (имена не минифицированы).
import { chromium } from 'playwright';

const [url, ms = '15000', rate = '1'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
await cdp.send('Profiler.start');
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForTimeout(Number(ms));
const { profile } = await cdp.send('Profiler.stop');
await browser.close();

const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map();
profile.nodes.forEach((n) => (n.children || []).forEach((c) => parent.set(c, n.id)));
const key = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
const self = new Map(), incl = new Map();
profile.samples.forEach((id, i) => {
  const d = profile.timeDeltas[i] || 0;
  const k0 = key(byId.get(id));
  self.set(k0, (self.get(k0) || 0) + d);
  const seen = new Set();
  for (let x = id; x; x = parent.get(x)) {
    const k = key(byId.get(x));
    if (seen.has(k)) continue;
    seen.add(k);
    incl.set(k, (incl.get(k) || 0) + d);
  }
});
const top = (m, n) => [...m].filter(([k]) => !/^\((root|idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${String(Math.round(v / 1000)).padStart(6)}ms ${k}`).join('\n');
console.log('--- inclusive\n' + top(incl, 45));
console.log('--- self\n' + top(self, 25));
