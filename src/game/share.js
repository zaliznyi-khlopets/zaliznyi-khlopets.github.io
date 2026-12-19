// Карточка результату для сторіс (PNG 1080×1920) і «побий рекорд друга»: Web Share API, інакше — завантаження.
// Малюється на 2D-canvas «афішею»: велика цифра, штамп фіналу, колія-прогрес, досягнення, адреса гри.
// Розвідка трьох напрямів (кадр гри, табло, афіша) — docs/review/s5g/explore/README.md.
import { ROUTE } from './route.js';
import { MAX_RUN_KG } from './patterns.js';
import { WINTER } from '../season.js';

const W = 1080, H = 1920;
const C = { night: '#050914', night9: '#0A1228', night8: '#111C3D', night7: '#1B2A57', ink: '#EEF1FA', ink3: '#AEB7D6', ink5: '#7D8AB4',
  shirt: '#FFD23F', sodium: '#FF9F43', green: '#35E08B', red: '#FF5544', };
const D = (px) => `800 ${px}px "Fixel Display", system-ui, sans-serif`;
const T = (px, w = 600) => `${w} ${px}px "Fixel Text", system-ui, sans-serif`;
export const fmtKg = (kg) => Math.abs(kg).toFixed(1).replace('.', ',');
const nf = new Intl.NumberFormat('uk-UA');

/** Посилання-виклик: рекорд у URL, без персональних даних (нік — за бажанням гравця). */
export function challengeUrl({ kg, nick, seed }) {
  const u = new URL('/game/', location.origin.includes('localhost') ? 'https://kyrylo.site' : location.origin);
  u.searchParams.set('vs', fmtKg(kg).replace(',', '.'));
  if (nick) u.searchParams.set('n', nick.slice(0, 20));
  if (seed) u.searchParams.set('s', String(seed));
  return u.toString();
}

/** Виклик друга з поточного URL → { kg, nick, seed } | null. Значення перевіряються: це чужий ввід. */
export function readChallenge(q = new URLSearchParams(location.search)) {
  const kg = Number(q.get('vs'));
  if (!Number.isFinite(kg) || kg <= 0 || kg > MAX_RUN_KG) return null;
  const nick = (q.get('n') || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20);
  const seed = Number(q.get('s')) || null;
  return { kg: Math.round(kg * 10) / 10, nick, seed: seed && seed > 20260000 && seed < 20991231 ? seed : null };
}

/** → Promise<Blob> карточки 1080×1920. */
export async function renderCard(res, { achievements = [], daily = true, best = null, antiBonus = false, rankLabel = '' } = {}) {
  await Promise.all([document.fonts.load(D(100)), document.fonts.load(T(40)), document.fonts.load(T(40, 400))]).catch(() => {});
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.textBaseline = 'alphabetic';
  // ніч і туман
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#03060F'); sky.addColorStop(0.45, C.night9); sky.addColorStop(1, C.night);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  if (WINTER) drawWinterDecor(g);
  const gained = res.weight > 190;
  const kgText = `${gained ? '+' : '−'}${fmtKg(gained ? res.weight - 190 : res.kg)} кг`;
  const st = ROUTE[res.station];
  const where = res.reason === 'finish' ? 'добіг до кінцевої' : res.station === 0 ? 'ще в Лозовій' : `добіг до ${st.gen}`;

  drawPoster(g, res, kgText, gained, where, rankLabel);

  if (antiBonus && !gained) eventBadge(g, 1345);

  // досягнення цього забігу
  if (achievements.length) {
    let y = 1450;
    g.font = T(30); g.fillStyle = C.ink5; g.textAlign = 'left'; g.fillText('НОВІ ДОСЯГНЕННЯ', 96, y);
    y += 26;
    for (const a of achievements.slice(0, 2)) { chip(g, 96, y, a.title); y += 86; }
  }
  // низ: виклик і адреса
  g.textAlign = 'center';
  g.fillStyle = C.shirt; g.font = D(64);
  g.fillText(gained ? 'Твоя черга — зроби краще' : 'Твоя черга', W / 2, 1760);
  g.fillStyle = C.ink3; g.font = T(34, 400);
  g.fillText(`kyrylo.site/game${daily ? ` · Рейс дня ${dayLabel(res.seed)}` : ''}`, W / 2, 1826);
  if (best) { g.fillStyle = C.ink5; g.font = T(28, 400); g.fillText(best, W / 2, 1872); }
  g.fillStyle = C.ink5; g.font = T(22, 600); g.fillText('made by Avenue Digital', W / 2, best ? 1904 : 1874);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}

function drawPoster(g, res, kgText, gained, where, rankLabel = '') {
  // ліхтарі перону й туман
  for (const x of [170, 910]) { const r = g.createRadialGradient(x, 380, 0, x, 380, 420); r.addColorStop(0, '#FF9F4366'); r.addColorStop(1, '#FF9F4300'); g.fillStyle = r; g.fillRect(0, 0, W, 900); }
  brand(g, 96, 140);
  // штамп фіналу забігу — сміх, а не поразка
  stamp(g, W - 310, 330, res.reason === 'finish' ? 'НОВЕ ЖИТТЯ!' : res.reason === 'coach' ? 'СПІЙМАВ!' : 'БАХ!', res.reason === 'finish' ? C.shirt : C.red);
  g.textAlign = 'center'; g.fillStyle = C.ink3; g.font = T(52, 400); g.fillText(gained ? 'Через мене Кирило набрав' : 'Я скинув за Кирила', W / 2, 560);
  g.fillStyle = gained ? C.red : C.green; g.font = D(260); fit(g, kgText, W / 2, 820, W - 120, 'center');
  g.fillStyle = C.ink; g.font = D(56); g.fillText(where[0].toUpperCase() + where.slice(1), W / 2, rankLabel && !gained ? 935 : 960);
  if (rankLabel && !gained) rankBadge(g, rankLabel, 982);
  // колія-прогрес 4 станції
  const y = 1140, x0 = 140, x1 = W - 140, f = Math.min(1, res.distance / ROUTE[ROUTE.length - 1].at);
  g.fillStyle = C.night7; g.fillRect(x0, y - 5, x1 - x0, 10);
  g.fillStyle = C.shirt; g.fillRect(x0, y - 5, (x1 - x0) * f, 10);
  ROUTE.forEach((s, i) => {
    const x = x0 + (x1 - x0) * (s.at / ROUTE[ROUTE.length - 1].at);
    g.fillStyle = res.distance >= s.at ? C.shirt : C.night7; g.beginPath(); g.arc(x, y, 18, 0, 7); g.fill();
    g.fillStyle = C.ink5; g.font = T(28); g.textAlign = i === 0 ? 'left' : i === ROUTE.length - 1 ? 'right' : 'center';
    g.fillText(s.name.toUpperCase(), x, y + 70);
  });
  g.textAlign = 'center'; g.fillStyle = C.ink3; g.font = T(36, 400);
  const line = [`${nf.format(Math.round(res.distance))} м`, `комбо ${res.stats.maxCombo}`];
  if (res.stats.bosses) line.push(`босів ×${res.stats.bosses}`);
  if (res.stats.parries) line.push(`відбито ×${res.stats.parries}`);
  if (res.stats.tarpans) line.push(`«Тарпан» ×${res.stats.tarpans}`);
  if (!res.stats.junk) line.push('без фастфуду');
  fit(g, line.join(' · '), W / 2, 1300, W - 96, 'center');
}

// ---------------------------------------------------------------- дрібниці
function brand(g, x, y) {
  // знак «рейка-Ж»: дві рейки зі шпалою
  g.fillStyle = C.shirt; g.fillRect(x, y - 44, 10, 52); g.fillRect(x + 30, y - 44, 10, 52); g.fillRect(x - 8, y - 22, 56, 10);
  g.textAlign = 'left'; g.fillStyle = C.ink; g.font = D(40); g.fillText('Залізний хлопець', x + 72, y);
}
function stamp(g, x, y, text, color) {
  g.save(); g.translate(x, y); g.rotate(-0.16);
  g.font = D(text.length > 9 ? 64 : text.length > 6 ? 76 : 86); const w = g.measureText(text).width + 70;
  g.strokeStyle = color; g.lineWidth = 9; round(g, -w / 2, -72, w, 130, 18); g.stroke();
  g.lineWidth = 3; round(g, -w / 2 + 12, -60, w - 24, 106, 12); g.stroke();
  g.fillStyle = color; g.textAlign = 'center'; g.fillText(text, 0, 22);
  g.restore();
}
function chip(g, x, y, text) {
  g.font = T(34); const w = g.measureText(text).width + 104;
  g.fillStyle = '#FFD23F1f'; round(g, x, y, w, 66, 33); g.fill();
  g.strokeStyle = '#FFD23F88'; g.lineWidth = 2; round(g, x, y, w, 66, 33); g.stroke();
  g.fillStyle = C.shirt; g.beginPath(); g.arc(x + 38, y + 33, 12, 0, 7); g.fill();
  g.textAlign = 'left'; g.fillText(text, x + 64, y + 45);
}
function rankBadge(g, txt, y) {
  g.font = D(34);
  const w = Math.min(W - 120, g.measureText(txt).width + 92);
  const x = (W - w) / 2;
  g.save();
  g.shadowColor = '#00F5D466'; g.shadowBlur = 26;
  g.fillStyle = 'rgba(7, 22, 34, 0.92)'; round(g, x, y, w, 74, 37); g.fill();
  g.restore();
  g.strokeStyle = '#00F5D4'; g.lineWidth = 3; round(g, x, y, w, 74, 37); g.stroke();
  g.fillStyle = C.shirt;
  fit(g, txt, W / 2, y + 48, w - 42, 'center');
}
function eventBadge(g, y) {
  const txt = WINTER ? '❄ РІЗДВЯНИЙ РЕЙС · ПРОТИ АНТИБОНУСУ · −45+ КГ ❄' : '★ ПРОТИ АНТИБОНУСУ · −45+ КГ · 11 ЕФІР ★';
  g.font = D(30);
  const w = Math.min(W - 96, g.measureText(txt).width + 88);
  const x = (W - w) / 2;
  g.save();
  g.shadowColor = '#FFD23F55'; g.shadowBlur = 24;
  g.fillStyle = '#181408e6'; round(g, x, y, w, 68, 16); g.fill();
  g.restore();
  g.strokeStyle = C.shirt; g.lineWidth = 3; round(g, x, y, w, 68, 16); g.stroke();
  g.strokeStyle = '#FFD23F55'; g.lineWidth = 1.5; round(g, x + 6, y + 6, w - 12, 56, 11); g.stroke();
  g.fillStyle = C.shirt;
  fit(g, txt, W / 2, y + 45, w - 36, 'center');
}
function drawWinterDecor(g) {
  // Тонка різдвяна гірлянда вздовж верхнього краю картки
  g.save();
  g.strokeStyle = 'rgba(255,210,63,0.32)'; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(0, 32); g.quadraticCurveTo(W * 0.25, 68, W * 0.5, 36); g.quadraticCurveTo(W * 0.75, 68, W, 32); g.stroke();
  const cols = ['#FFD23F', '#FF5544', '#35E08B', '#FF9F43'];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16, x = u * W;
    const localU = (u % 0.5) * 2;
    const y = 34 + Math.sin(localU * Math.PI) * 20;
    const col = cols[i % cols.length];
    const rg = g.createRadialGradient(x, y, 0, x, y, 18);
    rg.addColorStop(0, `${col}dd`); rg.addColorStop(1, `${col}00`);
    g.fillStyle = rg; g.beginPath(); g.arc(x, y, 18, 0, 7); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill();
  }
  // Детерміновані м’які сніжинки по краях картки (не перекривають центр)
  let s = 2026;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 42; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side < 0 ? rnd() * 210 : W - rnd() * 210;
    const y = 90 + rnd() * (H - 180);
    const r = 2.2 + rnd() * 4.5;
    g.fillStyle = `rgba(238,246,255,${(0.16 + rnd() * 0.28).toFixed(2)})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  g.restore();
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
