// Контактный лист: все PNG из папки → одна картинка-сетка с подписями (для ревью моделей и кадров).
//   node tools/contact-sheet.mjs <папка> <out.png> [колонок=5] [ширина ячейки=320]
import { chromium } from 'playwright';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, out, cols = 5, cell = 320] = process.argv.slice(2);
const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
const html = `<body style="margin:0;background:#1b1d22;display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:2px;font:13px sans-serif;color:#eee">` +
  files.map((f) => `<div><img src="data:image/png;base64,${readFileSync(join(dir, f)).toString('base64')}" width="${cell}" style="display:block"><div style="padding:2px 6px">${f.replace('.png', '')}</div></div>`).join('') + '</body>';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: cols * (+cell + 2), height: 400 } });
await p.setContent(html); await p.waitForTimeout(300);
await p.screenshot({ path: out, fullPage: true });
await b.close();
console.log('OK', out, files.length);
