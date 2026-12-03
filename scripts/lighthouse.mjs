// Lighthouse mobile через Chromium из Playwright: node scripts/lighthouse.mjs <url> <out.json>
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [url = 'http://localhost:4173/', out = 'docs/review/s1/perf/lh-mobile.json'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--remote-debugging-port=9333'] });
try {
  execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['-y', 'lighthouse@13', url, '--port=9333', '--form-factor=mobile',
    '--only-categories=performance,accessibility,best-practices,seo', '--output=json', `--output-path=${out}`, '--quiet'], { stdio: 'inherit', shell: true });
} finally { await browser.close(); }
const r = JSON.parse(readFileSync(out, 'utf8'));
for (const [k, v] of Object.entries(r.categories)) console.log(k.padEnd(16), Math.round(v.score * 100));
for (const a of ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index']) console.log(a.padEnd(26), r.audits[a].displayValue);
for (const a of Object.values(r.audits)) if (a.score !== null && a.score < 0.9 && !['informative', 'notApplicable', 'manual'].includes(a.scoreDisplayMode)) console.log('  -', a.id, a.score, a.displayValue || '');
