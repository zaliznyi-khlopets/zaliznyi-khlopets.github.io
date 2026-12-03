// Open Graph картинки 1200×630 из живой 3D-сцены + типографика сайта. Нужен запущенный dev-сервер.
// node scripts/og.mjs [http://localhost:5173]
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const base = process.argv[2] || 'http://localhost:5173';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(`${base}/?mock=start`, { waitUntil: 'load' });
await page.addStyleTag({ content: '.hero__board,.hero__bottom,.topbar,.hero::after{display:none!important} .hero{min-height:630px!important;height:630px!important}' });
await page.waitForTimeout(11000);
const bg = (await page.locator('.hero').screenshot()).toString('base64');

const css = `@font-face{font-family:D;src:url(${base}/fonts/FixelDisplay-ExtraBold.woff2)}@font-face{font-family:T;src:url(${base}/fonts/FixelText-SemiBold.woff2)}
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;background:#050914 url(data:image/png;base64,${bg}) center/cover;color:#EEF1FA;font-family:T}
.sc{position:absolute;inset:0;background:linear-gradient(90deg,#050914f2 0,#050914d0 46%,#05091400 75%)}
.c{position:absolute;left:72px;top:64px;bottom:64px;width:640px;display:flex;flex-direction:column;justify-content:space-between}
.l{font:600 20px T;letter-spacing:.14em;text-transform:uppercase;color:#FFD23F}
h1{font:800 76px/1 D;letter-spacing:-.02em;margin-top:18px}
p{font:600 26px/1.35 T;color:#AEB7D6;margin-top:22px;max-width:560px}
.b{display:flex;align-items:center;gap:16px}.b img{width:56px;height:56px;border-radius:12px}.b span{font:800 30px D;white-space:nowrap}
.f{display:inline-flex;gap:6px;margin-top:26px}.f i{font:800 84px/1 D;font-style:normal;width:62px;height:96px;display:grid;place-items:center;background:linear-gradient(#1b1f2c 0 50%,#0b0d14 50%);border-radius:8px;color:#F5EDD6;box-shadow:0 10px 24px #000a;position:relative}.f i:after{content:'';position:absolute;left:0;right:0;top:50%;height:2px;background:#000}
.b .u{font:600 22px T;color:#FFD23F}`;
const cards = {
  home: `<div class="l">Кирило Черних · Лозова</div><h1>Наступна станція — нове життя</h1><p>Табло ваги після кожного ефіру, прогноз фіналу і гра, де можна пограти за&nbsp;Кирила.</p>`,
  game: `<div class="l">Гра за Кирила · незабаром</div><h1>Втеча по дахах потягів</h1><p>Вага замість очок. Тренування, нічний хот‑дог і&nbsp;погоня тренера.</p>`,
  prognoz: `<div class="l">Народний прогноз</div><h1>Скільки Кирило важитиме у&nbsp;фіналі?</h1><div class="f"><i>?</i><i>?</i><i>?</i></div>`,
};
for (const [name, body] of Object.entries(cards)) {
  await page.setContent(`<!doctype html><html lang="uk"><head><meta charset="utf-8"><style>${css}</style></head><body><div class="sc"></div><div class="c"><div>${body}</div><div class="b"><img src="${base}/mark.svg"><span>Залізний хлопець</span><span class="u" style="margin-left:auto">zaliznyi-khlopets.github.io</span></div></div></body></html>`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  writeFileSync(`public/og/${name}.png`, await page.screenshot({ type: 'png' }));
  console.log('og', name);
}
// иконка для iOS
await page.setContent(`<html><body style="margin:0;background:#050914"><img src="${base}/mark.svg" style="width:180px;height:180px;display:block"></body></html>`, { waitUntil: 'load' });
await page.setViewportSize({ width: 180, height: 180 });
writeFileSync('public/apple-touch-icon.png', await page.screenshot());
await browser.close();
