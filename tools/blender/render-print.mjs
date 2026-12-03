// Рендер текстуры принта футболки: node tools/blender/render-print.mjs [путь к FixelDisplay-ExtraBold.woff2]
// Нужен playwright (devDependency сайта). Результат: tools/blender/shirt_print.png (1024×1024, прозрачный фон).
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const font = process.argv[2] ? pathToFileURL(path.resolve(process.argv[2])).href : '';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.goto(pathToFileURL(path.join(here, 'shirt-print.html')).href + (font ? `?font=${encodeURIComponent(font)}` : ''));
await page.waitForFunction(() => document.title === 'ready');
const data = await page.evaluate(() => document.getElementById('c').toDataURL('image/png'));
const { writeFileSync } = await import('node:fs');
writeFileSync(path.join(here, 'shirt_print.png'), Buffer.from(data.split(',')[1], 'base64'));
await browser.close();
console.log('tools/blender/shirt_print.png');
