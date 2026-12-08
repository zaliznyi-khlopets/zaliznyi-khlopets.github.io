// Сводка отчёта Lighthouse: node scripts/lh-sum.mjs <report.json> — баллы, метрики, кто грузит главный поток
import { readFileSync } from 'node:fs';

const r = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const [k, v] of Object.entries(r.categories)) console.log(k.padEnd(16), Math.round(v.score * 100));
for (const a of ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index']) console.log(a.padEnd(26), r.audits[a].displayValue);
const lcp = r.audits['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.snippet;
if (lcp) console.log('LCP element', lcp.slice(0, 160));
console.log('-- bootup (scripting ms):');
for (const i of r.audits['bootup-time'].details.items.slice(0, 8)) console.log('  ', Math.round(i.scripting), Math.round(i.total), i.url);
console.log('-- long tasks:');
for (const i of (r.audits['long-tasks']?.details?.items || []).slice(0, 10)) console.log('  ', Math.round(i.startTime), Math.round(i.duration), i.url);
console.log('-- main thread by category:');
for (const i of r.audits['mainthread-work-breakdown'].details.items) console.log('  ', i.groupLabel, Math.round(i.duration));
for (const a of Object.values(r.audits)) if (a.score !== null && a.score < 0.9 && !['informative', 'notApplicable', 'manual'].includes(a.scoreDisplayMode)) console.log('  -', a.id, a.score, a.displayValue || '');
