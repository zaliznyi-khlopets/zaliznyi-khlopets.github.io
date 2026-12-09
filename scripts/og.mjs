// Open Graph картинки 1200×630 из живой 3D-сцены + типографика сайта. Нужен запущенный сервер.
// node scripts/og.mjs [http://localhost:4173]
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:4173';
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ args }).catch(() => chromium.launch({ channel: 'chrome', args }));
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });

// 1. Живая 3D-сцена перона с Кириллом и «Тарпаном» (для home и prognoz)
await page.goto(`${base}/?mock=start`, { waitUntil: 'load', timeout: 60000 });
await page.addStyleTag({ content: '.hero__board,.hero__bottom,.topbar,.hero::after{display:none!important} .hero{min-height:630px!important;height:630px!important}' });
await page.keyboard.press('Shift');
await page.waitForSelector('[data-scene][data-ready]', { timeout: 120000 });
await page.waitForTimeout(7200);
const heroBg = (await page.locator('.hero').screenshot()).toString('base64');

// 2. Живой кадр з 3D-гри (для game): чекаємо повний біг і ставимо Кирила праворуч від тексту
await page.goto(`${base}/game/`, { waitUntil: 'load', timeout: 60000 });
await page.waitForSelector('#start:not([hidden])', { timeout: 120000 });
await page.addStyleTag({ content: '.hud,.screen,.topbar,.swipe-hint,.bubble,.event,.station{display:none!important}' });
await page.evaluate(() => {
  const r = window.__zkGame.runner;
  r.start(true);
  r.d = 120; r.p.lane = 2; r.p.x = 3.3; r.coachGap = 7.5;
  for (let i = 0; i < 40; i++) r.frame(1 / 60, false);
  r.burst(r.p.x, 1.2, -r.d, 0x35e08b, 20, 3.2, 3.8);
  r.frame(1 / 60, true);
});
await page.waitForTimeout(200);
const gameBg = (await page.locator('#stage').screenshot()).toString('base64');

const baseCss = `@font-face{font-family:D;src:url(${base}/fonts/FixelDisplay-ExtraBold.woff2)}@font-face{font-family:T;src:url(${base}/fonts/FixelText-SemiBold.woff2)}
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;color:#EEF1FA;font-family:T;background-color:#050914;background-size:cover;background-position:center}
.sc{position:absolute;inset:0;background:linear-gradient(90deg,#050914f5 0,#050914d8 46%,#05091400 76%)}
.c{position:absolute;left:72px;top:64px;bottom:64px;width:640px;display:flex;flex-direction:column;justify-content:space-between}
.l{font:600 20px T;letter-spacing:.14em;text-transform:uppercase;color:#FFD23F}
h1{font:800 74px/1 D;letter-spacing:-.02em;margin-top:18px}
p{font:600 26px/1.35 T;color:#AEB7D6;margin-top:22px;max-width:560px}
.b{display:flex;align-items:center;gap:16px}.b img{width:56px;height:56px;border-radius:12px}.b span{font:800 30px D;white-space:nowrap}
.f{display:inline-flex;gap:6px;margin-top:26px}.f i{font:800 84px/1 D;font-style:normal;width:62px;height:96px;display:grid;place-items:center;background:linear-gradient(#1b1f2c 0 50%,#0b0d14 50%);border-radius:8px;color:#F5EDD6;box-shadow:0 10px 24px #000a;position:relative}.f i:after{content:'';position:absolute;left:0;right:0;top:50%;height:2px;background:#000}
.b .u{font:600 22px T;color:#FFD23F}`;

const cards = {
  home: { bg: heroBg, html: `<div class="l">Кирило Черних · Лозова</div><h1>Наступна станція: нове життя</h1><p>Табло ваги після кожного ефіру, прогноз фіналу і гра, де можна пограти за&nbsp;Кирила.</p>` },
  game: { bg: gameBg, html: `<div class="l">Гра за Кирила · Рейс дня</div><h1>Тікай від тренера</h1><p>Вага замість очок. Нічний перекус у&nbsp;депо і&nbsp;втеча по&nbsp;дахах потягів.</p>` },
  prognoz: { bg: heroBg, html: `<div class="l">Народний прогноз</div><h1>Скільки Кирило важитиме у&nbsp;фіналі?</h1><div class="f"><i>?</i><i>?</i><i>?</i></div>` },
};

for (const [name, { bg, html }] of Object.entries(cards)) {
  await page.setContent(`<!doctype html><html lang="uk"><head><meta charset="utf-8"><style>${baseCss} body{background-image:url(data:image/png;base64,${bg})}</style></head><body><div class="sc"></div><div class="c"><div>${html}</div><div class="b"><img src="${base}/mark.svg"><span>Залізний хлопець</span><span class="u" style="margin-left:auto">zaliznyi-khlopets.github.io</span></div></div></body></html>`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  writeFileSync(`public/og/${name}.png`, await page.screenshot({ type: 'png' }));
  console.log('og', name);
}

await page.setContent(`<html><body style="margin:0;background:#050914"><img src="${base}/mark.svg" style="width:180px;height:180px;display:block"></body></html>`, { waitUntil: 'load' });
await page.setViewportSize({ width: 180, height: 180 });
writeFileSync('public/apple-touch-icon.png', await page.screenshot());
await browser.close();
