// Разбор длинных задач главного потока в готовой трассе (Lighthouse --save-assets или DevTools):
// node scripts/trace-tasks.mjs <trace.json> [minMs=50] — время от навигации, длительность, самые дорогие события внутри.
import { readFileSync } from 'node:fs';

const [file, min = '50'] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(file, 'utf8'));
const all = raw.traceEvents || raw;
const nav = all.find((e) => e.name === 'navigationStart' && e.args?.data?.isLoadingMainFrame)?.ts ?? all.find((e) => e.name === 'navigationStart')?.ts;
const mainPid = all.find((e) => e.name === 'TracingStartedInBrowser')?.args?.data?.frames?.find((f) => !f.parent)?.processId;
const thread = all.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain' && (!mainPid || e.pid === mainPid));
const ev = all.filter((e) => e.ph === 'X' && e.dur && e.pid === thread.pid && e.tid === thread.tid);
const tasks = ev.filter((e) => e.name === 'RunTask' && e.dur > Number(min) * 1000).sort((a, b) => a.ts - b.ts);
const label = (e) => {
  const d = e.args?.data || {};
  if (['FunctionCall', 'EvaluateScript', 'v8.evaluateModule', 'TimerFire', 'EventDispatch', 'FireAnimationFrame'].includes(e.name))
    return `${e.name}(${(d.url || '').split('/').pop()}${d.functionName ? ':' + d.functionName : ''}${d.type ? ':' + d.type : ''}${d.lineNumber ? ':' + d.lineNumber : ''})`;
  return e.name;
};
let sum = 0;
for (const t of tasks) {
  sum += t.dur / 1000 - 50;
  const kids = ev.filter((e) => e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e !== t);
  const by = new Map();
  for (const e of kids) by.set(label(e), (by.get(label(e)) || 0) + e.dur);
  console.log(`@${((t.ts - nav) / 1000).toFixed(0)} ${(t.dur / 1000).toFixed(0)}ms:`, [...by].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)}`).join(' | '));
}
console.log('Σ(task−50) =', Math.round(sum), 'ms');
