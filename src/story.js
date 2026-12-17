// Картинки для сторис 1080×1920 из canvas: «Табло тижня» и «Мій прогноз». Грузится лениво по кнопке.
import { config } from './config.js';
import { fmtKg } from './flap.js';
import { tierAtLeast } from './donate.js';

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
  ctx.font = font(T(600), 24); ctx.fillStyle = '#7D8AB4'; ctx.fillText('made by Avenue Digital', W / 2, H - 118);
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
    label(ctx, '190', x0, y + 70, '#EEF1FA', 'left', 28); label(ctx, 'Нове життя', x1, y + 70, '#FFD23F', 'right', 28);
    ctx.font = font(T(400), 40); ctx.fillStyle = '#AEB7D6'; ctx.textAlign = 'center';
    ctx.fillText(`Пройдено ${Math.round(s.pct)}% шляху`, W / 2, y + 170);
  } else if (kind === 'pass') {
    pass(ctx, data);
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

// Квиток на «Тарпан»: «Я 47-й пасажир», нік, вагон/місце/посадка, рівень. Код на картинці не друкуємо.
function pass(ctx, t) {
  const isGold = tierAtLeast(t.tier, 'gold');
  const top = 230, h = 1130, cut = top + 700;
  const tk = document.createElement('canvas'); tk.width = W; tk.height = H;
  const tc = tk.getContext('2d');
  const g = tc.createLinearGradient(0, top, 0, top + h);
  if (isGold) { g.addColorStop(0, '#362708'); g.addColorStop(0.45, '#171c36'); g.addColorStop(1, '#0c1228'); }
  else { g.addColorStop(0, '#1a2a5c'); g.addColorStop(1, '#0c1533'); }
  tc.fillStyle = g; roundRect(tc, 90, top, W - 180, h, 44); tc.fill();
  // корінець згори: золотий для 500+, жовтий для інших
  tc.fillStyle = isGold ? '#FFD23F' : '#FFD23F'; tc.save(); roundRect(tc, 90, top, W - 180, 120, 44); tc.clip(); tc.fillRect(90, top, W - 180, 120); tc.restore();
  tc.globalCompositeOperation = 'destination-out';
  for (const x of [90, W - 90]) { tc.beginPath(); tc.arc(x, cut, 30, 0, 7); tc.fill(); }
  ctx.save(); ctx.shadowColor = isGold ? 'rgba(255,210,63,.35)' : 'rgba(0,0,0,.7)'; ctx.shadowBlur = 80; ctx.shadowOffsetY = 30; ctx.drawImage(tk, 0, 0); ctx.restore();
  if (isGold) { ctx.strokeStyle = '#FFD23F'; ctx.lineWidth = 4; roundRect(ctx, 90, top, W - 180, h, 44); ctx.stroke(); }

  const headLeft = t.tier === 'legend' ? '👑 ГОЛОВНИЙ СПОНСОР' : t.tier === 'vip' ? '★ VIP-МАШИНІСТ' : t.tier === 'gold' ? '★ ЗОЛОТИЙ КВИТОК' : '«Тарпан» · Лозова → Фінал';
  label(ctx, headLeft, 150, top + 76, '#050914', 'left', 30);
  label(ctx, isGold ? 'VIP' : 'Квиток', W - 150, top + 76, '#050914', 'right', 30);
  ctx.font = font(D, 64); ctx.fillStyle = '#EEF1FA'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('Я', 150, top + 300);
  const end = flaps(ctx, String(t.seat), 230, top + 180, 200);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; // flaps() лишає center/middle
  ctx.font = font(D, 64); ctx.fillStyle = '#EEF1FA'; ctx.fillText('-й', end + 6, top + 300);
  ctx.fillText('пасажир', 150, top + 500);
  ctx.font = font(T(400), 38); ctx.fillStyle = '#AEB7D6';
  ctx.fillText('потяга до фіналу Кирила', 150, top + 565);
  ctx.setLineDash([16, 16]); ctx.strokeStyle = isGold ? '#FFD23F88' : '#2f3f78'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(130, cut); ctx.lineTo(W - 130, cut); ctx.stroke(); ctx.setLineDash([]);
  label(ctx, 'Пасажир', 150, cut + 80);
  ctx.font = font(D, 72); ctx.fillStyle = '#FFD23F'; ctx.textAlign = 'left';
  ctx.fillText(truncate(ctx, t.nick, W - 300), 150, cut + 160);
  const cols = [['Вагон', String(t.wagon)], ['Місце', String(t.place)], ['Посадка', t.stationName]];
  cols.forEach(([k, v], i) => {
    const x = 150 + i * 250;
    label(ctx, k, x, cut + 250);
    ctx.font = font(D, i === 2 ? 52 : 64); ctx.fillStyle = '#EEF1FA'; ctx.textAlign = 'left';
    ctx.fillText(truncate(ctx, v, i === 2 ? W - 150 - x : 220), x, cut + 325);
  });
  const tierLine = t.tier === 'legend' ? '👑 Супер-скін «Прайм» + іменний «Тарпан» у грі'
    : t.tier === 'vip' ? '★ Ексклюзив «VIP Золото» + золота розтяжка у грі'
    : t.tier === 'gold' ? '★ Золота розтяжка над коліями у 3D-грі'
    : t.tier === 'wagon' ? 'Почесний пасажир · мій нік над коліями в грі' : 'Почесний пасажир';
  label(ctx, tierLine, 150, cut + 380, isGold ? '#FFD23F' : '#35E08B', 'left', 22);

  ctx.font = font(D, 56); ctx.fillStyle = '#EEF1FA'; ctx.textAlign = 'center';
  ctx.fillText('Сідай і ти', W / 2, 1490);
  ctx.font = font(T(400), 38); ctx.fillStyle = '#AEB7D6';
  ctx.fillText('Маршрут до фіналу — на сайті Кирила', W / 2, 1550);
}

function truncate(ctx, s, max) {
  if (ctx.measureText(s).width <= max) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
}
