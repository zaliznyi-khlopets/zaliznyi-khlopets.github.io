// Картинки для сторис 1080×1920 из canvas: «Табло тижня» и «Мій прогноз». Грузится лениво по кнопке.
import { config } from './config.js';
import { fmtKg } from './flap.js';

const W = 1080, H = 1920;
const D = "800 1px 'Fixel Display', sans-serif";
const T = (w) => `${w} 1px 'Fixel Text', sans-serif`;
const font = (base, px) => base.replace('1px', `${px}px`);

function night(ctx) {
  const g = ctx.createRadialGradient(W / 2, H * 0.78, 40, W / 2, H * 0.7, H * 0.8);
  g.addColorStop(0, '#1f3175'); g.addColorStop(0.35, '#0c1638'); g.addColorStop(1, '#050914');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // звёзды (детерминированно)
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 90; i++) { ctx.globalAlpha = 0.15 + rnd() * 0.5; ctx.fillRect(rnd() * W, rnd() * H * 0.45, 2, 2); }
  ctx.globalAlpha = 1;
  // фонари
  for (const [x, h] of [[110, 700], [330, 560], [750, 560], [970, 700]]) {
    const top = H * 0.74 - h;
    const glow = ctx.createRadialGradient(x, top, 0, x, top, 260);
    glow.addColorStop(0, 'rgba(255,190,110,.55)'); glow.addColorStop(1, 'rgba(255,159,67,0)');
    ctx.fillStyle = glow; ctx.fillRect(x - 260, top - 260, 520, 520);
    ctx.fillStyle = '#26315a'; ctx.fillRect(x - 3, top, 6, h);
    ctx.fillStyle = '#ffe2b0'; roundRect(ctx, x - 34, top - 6, 68, 14, 7); ctx.fill();
  }
  // перрон и жёлтая линия
  const pg = ctx.createLinearGradient(0, H * 0.74, 0, H);
  pg.addColorStop(0, '#18224a'); pg.addColorStop(1, '#050914');
  ctx.fillStyle = pg; ctx.fillRect(0, H * 0.74, W, H * 0.26);
  ctx.fillStyle = '#FFD23F';
  for (let x = 0; x < W; x += 60) ctx.fillRect(x, H * 0.74, 38, 8);
}

function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

function flaps(ctx, text, x, y, size) {
  const cw = size * 0.7, gap = size * 0.06, h = size * 1.12;
  for (const ch of text) {
    const w = ch === ',' ? cw * 0.5 : cw;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#1b1f2c'); g.addColorStop(0.5, '#10131c'); g.addColorStop(0.5, '#0b0d14'); g.addColorStop(1, '#10131c');
    ctx.fillStyle = g; roundRect(ctx, x, y, w, h, size * 0.09); ctx.fill();
    ctx.fillStyle = '#F5EDD6'; ctx.font = font(D, size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(ch, x + w / 2, y + h / 2 + size * 0.04);
    ctx.fillStyle = '#000'; ctx.fillRect(x, y + h / 2 - 1.5, w, 3);
    x += w + gap;
  }
  return x;
}

function board(ctx, y, h) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 80; ctx.shadowOffsetY = 30;
  ctx.fillStyle = '#0c101c'; roundRect(ctx, 70, y, W - 140, h, 36); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#222a45'; ctx.lineWidth = 3; roundRect(ctx, 70, y, W - 140, h, 36); ctx.stroke();
  ctx.fillStyle = '#3b4460';
  for (const x of [100, W - 100]) { ctx.beginPath(); ctx.arc(x, y + 30, 7, 0, 7); ctx.fill(); }
}

function label(ctx, text, x, y, color = '#7D8AB4', align = 'left', size = 30) {
  ctx.font = font(T(600), size); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = '4px'; ctx.fillText(text.toUpperCase(), x, y); ctx.letterSpacing = '0px';
}

function footer(ctx) {
  ctx.textAlign = 'center';
  ctx.font = font(D, 64); ctx.fillStyle = '#EEF1FA'; ctx.fillText('Залізний хлопець', W / 2, H - 250);
  ctx.font = font(T(600), 38); ctx.fillStyle = '#FFD23F'; ctx.fillText(config.shortUrl, W / 2, H - 180);
}

export async function makeStory(kind, data) {
  await document.fonts.ready;
  await Promise.all(["800 64px 'Fixel Display'", "600 30px 'Fixel Text'"].map((f) => document.fonts.load(f).catch(() => {})));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  night(ctx);

  if (kind === 'board') {
    const { s } = data;
    board(ctx, 220, 720);
    label(ctx, 'Наступна станція', 130, 330);
    label(ctx, s.onlyStart ? 'Старт' : `Ефір ${s.last.episode}`, W - 130, 330, '#35E08B', 'right');
    ctx.font = font(D, 64); ctx.fillStyle = '#F5EDD6'; ctx.textAlign = 'left'; ctx.fillText('НОВЕ ЖИТТЯ', 130, 420);
    const end = flaps(ctx, fmtKg(s.last.kg).padStart(5, ' '), 130, 480, 190);
    ctx.font = font(D, 64); ctx.fillStyle = '#AEB7D6'; ctx.fillText('кг', end + 6, 680);
    ctx.fillStyle = '#1B2A57'; ctx.fillRect(130, 760, W - 260, 2);
    label(ctx, s.total > 0 ? 'Набрав' : 'Скинув', 130, 830);
    ctx.font = font(D, 72); ctx.fillStyle = s.total > 0 ? '#FF5544' : '#35E08B'; ctx.textAlign = 'right';
    ctx.fillText((s.total > 0 ? '+' : s.total < 0 ? '−' : '') + fmtKg(Math.abs(s.total)) + ' кг', W - 130, 840);
    // колія
    const x0 = 130, x1 = W - 130, y = 1100;
    const X = (kg) => x0 + ((190 - kg) / 100) * (x1 - x0);
    ctx.fillStyle = '#2A3C74'; ctx.fillRect(x0, y - 10, x1 - x0, 5); ctx.fillRect(x0, y + 6, x1 - x0, 5);
    ctx.fillStyle = '#FFD23F'; ctx.fillRect(x0, y - 10, X(s.last.kg) - x0, 5); ctx.fillRect(x0, y + 6, X(s.last.kg) - x0, 5);
    for (let kg = 190; kg >= 90; kg -= 10) { ctx.beginPath(); ctx.arc(X(kg), y, kg === 90 ? 16 : 10, 0, 7); ctx.fillStyle = kg >= s.last.kg ? '#FFD23F' : '#0A1228'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = kg >= s.last.kg || kg === 90 ? '#FFD23F' : '#2A3C74'; ctx.stroke(); }
    label(ctx, '190', x0, y + 70, '#EEF1FA', 'left', 28); label(ctx, '90 · Нове життя', x1, y + 70, '#FFD23F', 'right', 28);
    ctx.font = font(T(400), 40); ctx.fillStyle = '#AEB7D6'; ctx.textAlign = 'center';
    ctx.fillText(`Пройдено ${Math.round(s.pct)}% шляху`, W / 2, y + 170);
  } else {
    const { kg, nick } = data;
    // квиток: рисуем отдельно, вырезаем полукруги, кладём с тенью на сцену
    const tk = document.createElement('canvas'); tk.width = W; tk.height = H;
    const tc = tk.getContext('2d');
    const g = tc.createLinearGradient(0, 260, 0, 1160); g.addColorStop(0, '#16244e'); g.addColorStop(1, '#0c1533');
    tc.fillStyle = g; roundRect(tc, 90, 260, W - 180, 900, 44); tc.fill();
    tc.globalCompositeOperation = 'destination-out';
    for (const x of [90, W - 90]) { tc.beginPath(); tc.arc(x, 880, 30, 0, 7); tc.fill(); }
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 80; ctx.shadowOffsetY = 30; ctx.drawImage(tk, 0, 0); ctx.restore();
    label(ctx, 'Квиток-прогноз', 150, 360); label(ctx, 'Лозова → Нове життя', W - 150, 360, '#7D8AB4', 'right');
    ctx.font = font(D, 64); ctx.fillStyle = '#EEF1FA'; ctx.textAlign = 'left'; ctx.fillText('Я думаю, у фіналі', 150, 490);
    ctx.fillText('Кирило важитиме', 150, 570);
    const end = flaps(ctx, String(kg), 150, 630, 190);
    ctx.font = font(D, 64); ctx.fillStyle = '#AEB7D6'; ctx.fillText('кг', end + 8, 830);
    ctx.setLineDash([16, 16]); ctx.strokeStyle = '#2f3f78'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(130, 880); ctx.lineTo(W - 130, 880); ctx.stroke(); ctx.setLineDash([]);
    label(ctx, nick ? 'Пасажир' : 'А ти як думаєш?', 150, 970);
    ctx.font = font(D, 60); ctx.fillStyle = '#FFD23F'; ctx.textAlign = 'left';
    ctx.fillText(nick ? truncate(ctx, nick, W - 300) : 'Вгадай і ти', 150, 1060);
    ctx.font = font(D, 56); ctx.fillStyle = '#EEF1FA'; ctx.textAlign = 'center';
    ctx.fillText('А ти як думаєш?', W / 2, 1290);
    ctx.font = font(T(400), 38); ctx.fillStyle = '#AEB7D6';
    ctx.fillText('Вгадай вагу Кирила у фіналі на сайті', W / 2, 1350);
  }
  footer(ctx);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}

function truncate(ctx, s, max) {
  if (ctx.measureText(s).width <= max) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
}
