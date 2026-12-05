// Карточка результату для сторіс (PNG 1080×1920) і «побий рекорд друга»: Web Share API, інакше — завантаження.
// Малюється на 2D-canvas: кадр із гри (Кирило й тренер у момент «Спіймав!»), квиток з результатом, адреса гри.
import { ROUTE } from './route.js';

const W = 1080, H = 1920;
const C = { night: '#050914', night9: '#0A1228', night8: '#111C3D', night7: '#1B2A57', ink: '#EEF1FA', ink3: '#AEB7D6', ink5: '#7D8AB4',
  shirt: '#FFD23F', sodium: '#FF9F43', green: '#35E08B', red: '#FF5544', flap: '#10131C', flapInk: '#F5EDD6' };
const D = (px) => `800 ${px}px "Fixel Display", system-ui, sans-serif`;
const T = (px, w = 600) => `${w} ${px}px "Fixel Text", system-ui, sans-serif`;
export const fmtKg = (kg) => Math.abs(kg).toFixed(1).replace('.', ',');
const nf = new Intl.NumberFormat('uk-UA');

/** Знімок поточного кадру гри (той самий таск, що й малювання: буфер WebGL ще не очищено). */
export function captureFrame(runner) {
  runner.draw();
  const src = runner.renderer.domElement;
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  try { c.getContext('2d').drawImage(src, 0, 0); } catch { return null; }
  return c;
}

/** Посилання-виклик: рекорд у URL, без персональних даних (нік — за бажанням гравця). */
export function challengeUrl({ kg, nick, seed }) {
  const u = new URL('/game/', location.origin.includes('localhost') ? 'https://zaliznyi-khlopets.github.io' : location.origin);
  u.searchParams.set('vs', fmtKg(kg).replace(',', '.'));
  if (nick) u.searchParams.set('n', nick.slice(0, 20));
  if (seed) u.searchParams.set('s', String(seed));
  return u.toString();
}

/** Виклик друга з поточного URL → { kg, nick, seed } | null. Значення перевіряються: це чужий ввід. */
export function readChallenge(q = new URLSearchParams(location.search)) {
  const kg = Number(q.get('vs'));
  if (!Number.isFinite(kg) || kg <= 0 || kg > 100) return null;
  const nick = (q.get('n') || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20);
  const seed = Number(q.get('s')) || null;
  return { kg: Math.round(kg * 10) / 10, nick, seed: seed && seed > 20260000 && seed < 20991231 ? seed : null };
}

/** → Promise<Blob> карточки. variant: 'frame' (кадр + квиток, основний), 'board' (табло), 'poster' (велика цифра). */
export async function renderCard(res, { frame = null, variant = 'frame', achievements = [], daily = true, best = null } = {}) {
  await Promise.all([document.fonts.load(D(100)), document.fonts.load(T(40)), document.fonts.load(T(40, 400))]).catch(() => {});
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.textBaseline = 'alphabetic';
  // ніч і туман
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#03060F'); sky.addColorStop(0.45, C.night9); sky.addColorStop(1, C.night);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const gained = res.weight > 190;
  const kgText = `${gained ? '+' : '−'}${fmtKg(gained ? res.weight - 190 : res.kg)} кг`;
  const st = ROUTE[res.station];
  const where = res.reason === 'finish' ? 'добіг до кінцевої' : res.station === 0 ? 'ще в Лозовій' : `добіг до ${st.gen}`;

  if (variant === 'board') drawBoard(g, res, kgText, gained, where);
  else if (variant === 'poster') drawPoster(g, res, kgText, gained, where);
  else drawFrameCard(g, res, kgText, gained, where, frame);

  // досягнення цього забігу
  if (achievements.length && variant !== 'board') {
    let y = variant === 'poster' ? 1450 : 1480;
    g.font = T(30); g.fillStyle = C.ink5; g.textAlign = 'left'; g.fillText('НОВІ ДОСЯГНЕННЯ', 96, y);
    y += 26;
    for (const a of achievements.slice(0, 2)) { chip(g, 96, y, a.title); y += 86; }
  }
  // низ: виклик і адреса
  g.textAlign = 'center';
  g.fillStyle = C.shirt; g.font = D(64);
  g.fillText(gained ? 'Твоя черга — зроби краще' : 'Твоя черга', W / 2, 1760);
  g.fillStyle = C.ink3; g.font = T(34, 400);
  g.fillText(`zaliznyi-khlopets.github.io/game${daily ? ` · Рейс дня ${dayLabel(res.seed)}` : ''}`, W / 2, 1826);
  if (best) { g.fillStyle = C.ink5; g.font = T(28, 400); g.fillText(best, W / 2, 1872); }
  return new Promise((r) => c.toBlob(r, 'image/png'));
}

function drawFrameCard(g, res, kgText, gained, where, frame) {
  // верх: кадр із гри, обрізаний «cover», знизу розчиняється в ніч
  const fh = 1040;
  if (frame) {
    const s = Math.max(W / frame.width, fh / frame.height), w = frame.width * s, h = frame.height * s;
    g.drawImage(frame, (W - w) / 2, (fh - h) / 2 - 40, w, h);
  } else { g.fillStyle = C.night8; g.fillRect(0, 0, W, fh); }
  const fade = g.createLinearGradient(0, fh * 0.45, 0, fh);
  fade.addColorStop(0, '#05091400'); fade.addColorStop(1, C.night);
  g.fillStyle = fade; g.fillRect(0, 0, W, fh);
  const top = g.createLinearGradient(0, 0, 0, 220); top.addColorStop(0, '#050914cc'); top.addColorStop(1, '#05091400');
  g.fillStyle = top; g.fillRect(0, 0, W, 220);
  brand(g, 96, 112);
  // штамп «СПІЙМАВ!» / «НОВЕ ЖИТТЯ!»
  stamp(g, W - 250, 300, res.reason === 'finish' ? 'НОВЕ ЖИТТЯ!' : res.reason === 'coach' ? 'СПІЙМАВ!' : 'БАХ!', res.reason === 'finish' ? C.shirt : C.red);
  // квиток
  const y0 = 860, x0 = 64, w = W - 128, h = 560;
  ticket(g, x0, y0, w, h);
  g.textAlign = 'left';
  g.fillStyle = C.ink3; g.font = T(44, 400); g.fillText('Я скинув за Кирила', x0 + 64, y0 + 112);
  g.fillStyle = gained ? C.red : C.green; g.font = D(gained ? 150 : 190);
  fit(g, kgText, x0 + 56, y0 + 300, w - 112);
  // перфорація і корінець
  perf(g, x0 + 40, y0 + 360, w - 80);
  stats(g, x0 + 64, y0 + 452, w - 128, res, where);
}

function drawBoard(g, res, kgText, gained, where) {
  brand(g, 96, 140);
  g.textAlign = 'left'; g.fillStyle = C.ink5; g.font = T(34); g.fillText('ВІДПРАВЛЕННЯ · ЛОЗОВА → НОВЕ ЖИТТЯ', 96, 300);
  const x = 72, w = W - 144;
  // рама табло з гвинтами
  g.fillStyle = '#0B0E17'; round(g, x, 340, w, 900, 36); g.fill();
  g.strokeStyle = '#222A45'; g.lineWidth = 3; round(g, x, 340, w, 900, 36); g.stroke();
  for (const [sx, sy] of [[x + 34, 374], [x + w - 34, 374], [x + 34, 1206], [x + w - 34, 1206]]) { g.fillStyle = '#2A3150'; g.beginPath(); g.arc(sx, sy, 10, 0, 7); g.fill(); }
  g.fillStyle = C.ink5; g.font = T(30); g.fillText('ЗА КИРИЛА СКИНУВ', x + 70, 450);
  flapText(g, kgText.replace(' кг', ''), x + 64, 500, 150, gained ? C.red : C.flapInk);
  g.fillStyle = C.ink5; g.font = T(30); g.fillText('ДИСТАНЦІЯ', x + 70, 780); g.fillText('СТАНЦІЯ', x + w / 2 + 20, 780);
  flapText(g, `${Math.round(res.distance)}`, x + 64, 810, 96, C.flapInk);
  g.fillStyle = C.ink; g.font = D(64); g.fillText(where.replace('добіг до ', ''), x + w / 2 + 20, 900);
  g.fillStyle = C.ink5; g.font = T(30); g.fillText('НАЙКРАЩЕ КОМБО', x + 70, 1040);
  g.fillStyle = C.shirt; g.font = D(84); g.fillText(`${res.stats.maxCombo} підряд`, x + 70, 1140);
  g.fillStyle = C.ink3; g.font = T(44, 400); g.textAlign = 'center'; g.fillText('Я скинув за Кирила — побий мій рейс', W / 2, 1420);
}

function drawPoster(g, res, kgText, gained, where) {
  // ліхтарі перону й туман
  for (const x of [170, 910]) { const r = g.createRadialGradient(x, 380, 0, x, 380, 420); r.addColorStop(0, '#FF9F4366'); r.addColorStop(1, '#FF9F4300'); g.fillStyle = r; g.fillRect(0, 0, W, 900); }
  brand(g, 96, 140);
  g.textAlign = 'center'; g.fillStyle = C.ink3; g.font = T(52, 400); g.fillText('Я скинув за Кирила', W / 2, 560);
  g.fillStyle = gained ? C.red : C.green; g.font = D(260); fit(g, kgText, W / 2, 820, W - 120, 'center');
  g.fillStyle = C.ink; g.font = D(56); g.fillText(where[0].toUpperCase() + where.slice(1), W / 2, 960);
  // колія-прогрес 4 станції
  const y = 1120, x0 = 140, x1 = W - 140, f = Math.min(1, res.distance / ROUTE[ROUTE.length - 1].at);
  g.fillStyle = C.night7; g.fillRect(x0, y - 5, x1 - x0, 10);
  g.fillStyle = C.shirt; g.fillRect(x0, y - 5, (x1 - x0) * f, 10);
  ROUTE.forEach((s, i) => {
    const x = x0 + (x1 - x0) * (s.at / ROUTE[ROUTE.length - 1].at);
    g.fillStyle = res.distance >= s.at ? C.shirt : C.night7; g.beginPath(); g.arc(x, y, 18, 0, 7); g.fill();
    g.fillStyle = C.ink5; g.font = T(28); g.textAlign = i === 0 ? 'left' : i === ROUTE.length - 1 ? 'right' : 'center';
    g.fillText(s.name.toUpperCase(), x, y + 70);
  });
  g.textAlign = 'center'; g.fillStyle = C.ink3; g.font = T(36, 400);
  g.fillText(`${nf.format(Math.round(res.distance))} м · комбо ${res.stats.maxCombo} · ${res.stats.tarpans} «Тарпан»`, W / 2, 1300);
}

// ---------------------------------------------------------------- дрібниці
function brand(g, x, y) {
  // знак «рейка-Ж»: дві рейки зі шпалою
  g.fillStyle = C.shirt; g.fillRect(x, y - 44, 10, 52); g.fillRect(x + 30, y - 44, 10, 52); g.fillRect(x - 8, y - 22, 56, 10);
  g.textAlign = 'left'; g.fillStyle = C.ink; g.font = D(40); g.fillText('Залізний хлопець', x + 72, y);
}
function stamp(g, x, y, text, color) {
  g.save(); g.translate(x, y); g.rotate(-0.16);
  g.font = D(text.length > 9 ? 70 : 86); const w = g.measureText(text).width + 70;
  g.strokeStyle = color; g.lineWidth = 9; round(g, -w / 2, -72, w, 130, 18); g.stroke();
  g.lineWidth = 3; round(g, -w / 2 + 12, -60, w - 24, 106, 12); g.stroke();
  g.fillStyle = color; g.textAlign = 'center'; g.fillText(text, 0, 22);
  g.restore();
}
function ticket(g, x, y, w, h) {
  g.save();
  const grd = g.createLinearGradient(x, y, x + w, y + h); grd.addColorStop(0, '#15224A'); grd.addColorStop(1, '#0C1533');
  g.fillStyle = grd; round(g, x, y, w, h, 40); g.fill();
  g.strokeStyle = '#22305E'; g.lineWidth = 3; round(g, x, y, w, h, 40); g.stroke();
  g.globalCompositeOperation = 'destination-out'; // вирізи квитка
  for (const sx of [x, x + w]) { g.beginPath(); g.arc(sx, y + 360, 30, 0, 7); g.fill(); }
  g.restore();
}
function perf(g, x, y, w) { g.strokeStyle = '#2A3866'; g.lineWidth = 4; g.setLineDash([14, 14]); g.beginPath(); g.moveTo(x + 20, y); g.lineTo(x + w - 20, y); g.stroke(); g.setLineDash([]); }
function stats(g, x, y, w, res, where) {
  const cols = [['ДИСТАНЦІЯ', `${nf.format(Math.round(res.distance))} м`], ['СТАНЦІЯ', where.replace('добіг до ', '')], ['КОМБО', `${res.stats.maxCombo} підряд`]];
  const cw = w / 3;
  cols.forEach(([k, v], i) => {
    g.textAlign = 'left'; g.fillStyle = C.ink5; g.font = T(28); g.fillText(k, x + i * cw, y);
    g.fillStyle = C.ink; g.font = D(44); fit(g, v, x + i * cw, y + 60, cw - 24);
  });
}
function chip(g, x, y, text) {
  g.font = T(34); const w = g.measureText(text).width + 104;
  g.fillStyle = '#FFD23F1f'; round(g, x, y, w, 66, 33); g.fill();
  g.strokeStyle = '#FFD23F88'; g.lineWidth = 2; round(g, x, y, w, 66, 33); g.stroke();
  g.fillStyle = C.shirt; g.beginPath(); g.arc(x + 38, y + 33, 12, 0, 7); g.fill();
  g.textAlign = 'left'; g.fillText(text, x + 64, y + 45);
}
function flapText(g, text, x, y, size, color) {
  const cw = size * 0.66, ch = size * 1.22;
  [...text].forEach((ch1, i) => {
    const cx = x + i * (cw + 8);
    g.fillStyle = C.flap; round(g, cx, y, cw, ch, 10); g.fill();
    g.fillStyle = '#000'; g.fillRect(cx, y + ch / 2 - 2, cw, 3);
    g.fillStyle = color; g.font = D(size); g.textAlign = 'center'; g.fillText(ch1, cx + cw / 2, y + ch * 0.8);
  });
  g.textAlign = 'left';
}
function fit(g, text, x, y, maxW, align = 'left') {
  g.textAlign = align;
  const w = g.measureText(text).width;
  if (w > maxW) { const m = /(\d+)px/.exec(g.font); g.font = g.font.replace(/\d+px/, `${Math.floor(Number(m[1]) * maxW / w)}px`); }
  g.fillText(text, x, y);
}
function round(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
const dayLabel = (seed) => { const s = String(seed); return s.length === 8 ? `${s.slice(6, 8)}.${s.slice(4, 6)}` : ''; };

/** Поділитися карточкою: файл через Web Share, інакше — текст+посилання, інакше — завантаження PNG. → 'shared' | 'downloaded' | 'cancel' */
export async function shareCard(blob, { text, url }) {
  const file = new File([blob], 'zaliznyi-khlopets.png', { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${url}` }); return 'shared'; }
  } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'zaliznyi-khlopets.png';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}

/** Скопіювати посилання-виклик (або поділитися ним). → 'shared' | 'copied' | 'fail' */
export async function shareLink({ text, url }) {
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ text, url }); return 'shared'; } } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); return 'copied'; } catch { return 'fail'; }
}
