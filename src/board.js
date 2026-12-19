// Табло веса: первый экран, блок «Табло», колія 190 → 90, график по эфирам, отсчёт до финала.
import { setFlaps, flapsLoading, fmtKg } from './flap.js';
import { icons } from './icons.js';
import { now } from './data.js';

const $ = (s, r = document) => r.querySelector(s);
const NBSP = ' ';
const MINUS = '−';
const signed = (d) => (d > 0 ? '+' : d < 0 ? MINUS : '') + fmtKg(Math.abs(d)) + NBSP + 'кг';
// shortcut: Київ взимку = UTC+2 (ефіри жовтень–грудень після переходу на зимовий час); toLocaleDateString з timeZone коштує ~100 мс на слабкому телефоні
const dateUa = (iso) => { const d = new Date(new Date(iso).getTime() + 2 * 3600e3); return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const MONTHS_UA = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const dateLongUa = (iso) => { const d = new Date(new Date(iso).getTime() + 2 * 3600e3); return `${d.getUTCDate()}${NBSP}${MONTHS_UA[d.getUTCMonth()]}`; };

export function boardLoading() {
  flapsLoading($('[data-flap="hero"]'));
  flapsLoading($('[data-flap="now"]'));
}

/** Сводка: текущий вес, всего, за неделю, процент пути */
export function summarize(b) {
  const list = [...b.weighIns].sort((x, y) => x.episode - y.episode);
  const last = list.at(-1) || { kg: b.startKg, episode: 1 };
  const prev = list.length > 1 ? list.at(-2) : null;
  const total = last.kg - b.startKg;
  return {
    list, last, prev, total,
    week: prev ? last.kg - prev.kg : null,
    pct: Math.max(0, Math.min(100, ((b.startKg - last.kg) / (b.startKg - b.goalKg)) * 100)),
    onlyStart: list.length <= 1,
  };
}

export function renderBoard(b) {
  const s = summarize(b);
  const kgText = fmtKg(s.last.kg);
  const lost = $('[data-route-lost]'); // текст банки «На нове життя»: скинуті кг з того ж табло
  if (lost) { lost.hidden = s.total >= 0; lost.querySelector('b').textContent = fmtKg(-s.total) + NBSP + 'кг'; }
  const label = `Вага ${kgText} кілограма`;
  setFlaps($('[data-flap="hero"]'), kgText, { label });

  const isHomeStretch = s.last.episode >= 11 && !b.resultPublished;
  const status = $('[data-hero-status]');
  status.innerHTML = s.onlyStart
    ? `<i class="lamp-dot lamp-dot--amber"></i><span>Старт · ${dateUa(s.last.airedOn || '2026-10-04')}</span>`
    : isHomeStretch
      ? `<i class="lamp-dot lamp-dot--amber"></i><span>Ефір ${s.last.episode} · Домашній рейс</span>`
      : `<i class="lamp-dot"></i><span>Ефір ${s.last.episode} · ${dateUa(s.last.airedOn)}</span>`;
  if (b.fromCache) status.innerHTML = '<i class="lamp-dot lamp-dot--red"></i><span>Офлайн · останнє табло</span>';

  const delta = $('[data-hero-delta]');
  if (!s.onlyStart) {
    delta.hidden = false;
    const v = $('[data-hero-delta-value]');
    v.textContent = signed(s.total);
    v.classList.toggle('delta--up', s.total > 0);
    $('.label', delta).textContent = s.total > 0 ? 'Набрав' : 'Скинув';
  }

  // Блок «Табло» запускаем, когда он виден — чтобы человек увидел перещёлкивание
  const tablo = $('[data-tablo]');
  const run = () => {
    setFlaps($('[data-flap="now"]'), kgText, { label });
    stat('total', s.onlyStart ? '0' + NBSP + 'кг' : signed(s.total), s.total < 0 ? 'good' : s.total > 0 ? 'bad' : '');
    stat('week', s.week == null ? '—' : signed(s.week), s.week < 0 ? 'good' : s.week > 0 ? 'bad' : '');
    stat('pct', Math.round(s.pct) + NBSP + '%', s.pct > 0 ? 'good' : '');
  };
  onceVisible(tablo, run);

  const note = $('[data-tablo-note]');
  if (s.onlyStart) {
    note.textContent = 'Поки на табло лише старт. Перше зважування з’явиться тут після ефіру, заглядай у неділю ввечері.';
  } else if (isHomeStretch) {
    note.innerHTML = `<div class="tablo__ep11"><span class="tablo__pill">Ефір ${s.last.episode} · −5&nbsp;кг і&nbsp;виліт через антибонус → Домашній рейс</span><p>«З&nbsp;шоу вибили, з&nbsp;колії ні. До&nbsp;фіналу 3&nbsp;січня мене не&nbsp;покажуть по&nbsp;ТБ: тренуюсь удома сам. Скільки буде на&nbsp;вагах?»</p></div>`;
  } else if (s.week > 0) {
    note.textContent = 'Цього тижня стрілка пішла вгору. Буває. Залізо гартують і так: наступна станція все одно попереду.';
  } else {
    note.textContent = '';
  }
  $('[data-updated]').textContent = s.onlyStart ? 'Оновлюється після кожного ефіру' : isHomeStretch ? 'Темний перегін до фіналу 3 січня' : `Оновлено після ефіру ${s.last.episode}`;

  // Колія і графік — коли блок близько до екрана: без примусової розкладки на старті
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); renderRail(b, s); renderChart(b, s); } }, { rootMargin: '400px' });
  io.observe(tablo);
  return s;
}

function stat(key, text, tone) {
  const el = $(`[data-stat="${key}"]`);
  el.textContent = text;
  el.classList.toggle('is-good', tone === 'good');
  el.classList.toggle('is-bad', tone === 'bad');
}

function onceVisible(el, fn) {
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: 0.35 });
  io.observe(el);
}

// Колія: две рейки, шпалы, станция каждые 10 кг, поезд-маркер на текущем весе
function renderRail(b, s) {
  const W = Math.max(320, $('[data-rail]').clientWidth || 1000), H = 96, x0 = 14, x1 = W - 14, y = 46;
  const span = b.startKg - b.goalKg;
  const X = (kg) => x0 + ((b.startKg - kg) / span) * (x1 - x0);
  const cur = Math.max(b.goalKg, Math.min(b.startKg, s.last.kg));
  let sleepers = '';
  for (let x = x0; x <= x1; x += 12) sleepers += `<rect x="${x - 2}" y="${y - 11}" width="4" height="22" rx="1" fill="${x <= X(cur) ? '#4a3d12' : '#151e3e'}"/>`;
  let stations = '';
  for (let kg = b.startKg; kg >= b.goalKg; kg -= 10) {
    const on = kg >= cur;
    const goal = kg === b.goalKg;
    const showLabel = W > 600 || (b.startKg - kg) % 20 === 0;
    stations += `<g><circle cx="${X(kg)}" cy="${y}" r="${goal ? 8 : 5}" fill="${on ? '#FFD23F' : goal ? '#050914' : '#0A1228'}" stroke="${goal || on ? '#FFD23F' : '#2A3C74'}" stroke-width="2"/>
      ${showLabel ? `<text class="rail__label${on ? ' rail__label--on' : ''}${goal ? ' rail__label--goal' : ''}" x="${X(kg)}" y="${y + 34}" text-anchor="${goal && W > 600 ? 'end' : 'middle'}">${goal ? (W > 600 ? 'Нове життя' : 'Фінал') : kg}</text>` : ''}</g>`;
  }
  const mx = X(cur);
  $('[data-rail]').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Пройдено ${Math.round(s.pct)}% шляху: від ${b.startKg} до ${fmtKg(cur)} кг">
    ${sleepers}
    <line x1="${x0}" y1="${y - 6}" x2="${x1}" y2="${y - 6}" stroke="#2A3C74" stroke-width="2.5"/>
    <line x1="${x0}" y1="${y + 6}" x2="${x1}" y2="${y + 6}" stroke="#2A3C74" stroke-width="2.5"/>
    <line class="rail__done" x1="${x0}" y1="${y - 6}" x2="${mx}" y2="${y - 6}" stroke="#FFD23F" stroke-width="2.5" pathLength="1" stroke-dasharray="1"/>
    <line class="rail__done" x1="${x0}" y1="${y + 6}" x2="${mx}" y2="${y + 6}" stroke="#FFD23F" stroke-width="2.5" pathLength="1" stroke-dasharray="1"/>
    ${stations}
    <g transform="translate(${mx} ${y - 30})" class="rail__train">
      <rect x="-22" y="-12" width="44" height="22" rx="7" fill="#FFD23F"/>
      <rect x="-16" y="-7" width="10" height="7" rx="2" fill="#050914"/><rect x="-3" y="-7" width="10" height="7" rx="2" fill="#050914"/>
      <path d="M22 -2 h8" stroke="#FFD23F" stroke-width="2" stroke-linecap="round"/>
      <circle cx="17" cy="3" r="2.5" fill="#fff6d0"/>
    </g>
  </svg>`;
  const done = $('[data-rail]').querySelectorAll('.rail__done');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    onceVisible($('[data-rail]'), () => {
      done.forEach((l) => l.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 1400, easing: 'cubic-bezier(.16,1,.3,1)' }));
      $('.rail__train', $('[data-rail]'))?.animate([{ transform: `translate(${x0}px, ${y - 30}px)` }, { transform: `translate(${mx}px, ${y - 30}px)` }], { duration: 1400, easing: 'cubic-bezier(.16,1,.3,1)' });
    });
  }
}

// График по эфирам: ступени-шпалы, как профиль пути (+ «Темний перегін» після 11 ефіру)
function renderChart(b, s) {
  const el = $('[data-chart]');
  if (s.list.length < 2) { el.hidden = true; return; }
  el.hidden = false;
  const darkStretch = s.last.episode >= 11 && !b.resultPublished;
  const W = Math.max(320, el.clientWidth || 1000), H = W < 600 ? 188 : 248, pl = 8, pr = darkStretch ? 22 : 8, pt = 28, pb = 36;
  const kgs = s.list.map((w) => w.kg);
  const max = Math.max(b.startKg, ...kgs), min = Math.min(...kgs) - (darkStretch ? 28 : 10);
  const cols = darkStretch ? s.list.length + 1 : s.list.length;
  const X = (i) => pl + (i / (cols - 1)) * (W - pl - pr);
  const Y = (kg) => pt + ((max - kg) / (max - min)) * (H - pt - pb);
  const pts = s.list.map((w, i) => `${X(i)},${Y(w.kg)}`).join(' ');
  const lastIdx = s.list.length - 1;
  const area = `M${X(0)},${H - pb} L${pts.replaceAll(' ', ' L')} L${X(lastIdx)},${H - pb} Z`;
  const dots = s.list.map((w, i) => `<circle cx="${X(i)}" cy="${Y(w.kg)}" r="${i === lastIdx ? 6 : 3.5}" fill="${i === lastIdx ? '#FFD23F' : '#AEB7D6'}"/>
    <text x="${X(i)}" y="${H - 10}" text-anchor="middle" class="rail__label">${w.episode || 'Старт'}</text>`).join('');
  let darkSvg = '';
  if (darkStretch) {
    const xLast = X(lastIdx), xEnd = X(lastIdx + 1);
    const yLast = Y(s.last.kg), mysteryKg = Math.max(min + 8, s.last.kg - 18), yEnd = Y(mysteryKg);
    darkSvg = `<rect x="${xLast}" y="${pt - 8}" width="${xEnd - xLast}" height="${H - pb - pt + 8}" fill="#ffd23f0a" rx="6"/>
      <text x="${(xLast + xEnd) / 2}" y="${pt + 8}" text-anchor="middle" class="rail__label">${W < 520 ? 'Тиша' : 'Темний перегін'}</text>
      <line x1="${xLast}" y1="${yLast}" x2="${xEnd}" y2="${yEnd}" stroke="#FFD23F" stroke-width="2.5" stroke-dasharray="6 6" opacity="0.88"/>
      <circle cx="${xEnd}" cy="${yEnd}" r="6" fill="#0A1228" stroke="#FFD23F" stroke-width="2.5" stroke-dasharray="3 2"/>
      <text x="${xEnd}" y="${yEnd - 18}" text-anchor="end" class="rail__label rail__label--goal">? кг</text>
      <text x="${xEnd}" y="${H - 10}" text-anchor="middle" class="rail__label rail__label--goal">3.01</text>`;
  }
  const lastLabelY = Math.max(pt + 12, Y(s.last.kg) - 20);
  el.innerHTML = `<p class="label chart__title">Вага по ефірах</p>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Графік ваги по ефірах: ${s.list.map((w) => `${w.episode ? `ефір ${w.episode}` : 'старт'} — ${fmtKg(w.kg)} кг`).join(', ')}">
      <defs><linearGradient id="g-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#FFD23F" stop-opacity=".22"/><stop offset="1" stop-color="#FFD23F" stop-opacity="0"/></linearGradient></defs>
      <line x1="${pl}" x2="${W - (darkStretch ? 8 : pr)}" y1="${H - pb}" y2="${H - pb}" stroke="#1B2A57"/>
      <path d="${area}" fill="url(#g-area)"/>
      ${darkSvg}
      <polyline points="${pts}" fill="none" stroke="#FFD23F" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <text x="${X(lastIdx)}" y="${lastLabelY}" text-anchor="end" paint-order="stroke" stroke="#0b0e18" stroke-width="5" stroke-linejoin="round" class="rail__label rail__label--on">${fmtKg(s.last.kg)} кг</text>
    </svg>`;
}

/** Отсчёт до эфира финала. Возвращает true, если финал уже начался. */
let cdTimer = 0;
export function startCountdown(finaleAt, onStart) {
  const el = $('[data-countdown]');
  clearInterval(cdTimer);
  if (!finaleAt) { el.hidden = true; return false; }
  const t = new Date(finaleAt).getTime();
  const tick = () => {
    const ms = t - now();
    if (ms <= 0) {
      el.innerHTML = '<i class="lamp-dot lamp-dot--red"></i><span>Фінал в ефірі. Дивимось на&nbsp;СТБ</span>';
      clearInterval(cdTimer); onStart?.();
      return;
    }
    const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60;
    const p = (n) => String(n).padStart(2, '0');
    el.innerHTML = `<i class="lamp-dot lamp-dot--amber"></i><span>Фінал ${dateLongUa(finaleAt)} · <b>${d}&nbsp;${plural(d, 'день', 'дні', 'днів')} ${p(h)}:${p(m)}:${p(s)}</b></span>`;
  };
  el.hidden = false;
  cdTimer = setInterval(tick, 1000);
  tick();
  return t <= now();
}

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function errorNotice(target, onRetry, title = 'Табло не відповідає') {
  target.innerHTML = `<div class="notice" role="alert"><i class="lamp-dot lamp-dot--red"></i>
    <p class="notice__title">${title}</p>
    <p class="notice__text">${navigator.onLine ? 'Зв’язок із сервером обірвався. Таке буває на перегонах.' : 'Схоже, ти офлайн. Щойно зв’язок повернеться, оновимо.'}</p>
    <button class="btn btn--secondary btn--sm" type="button">${icons.retry}Спробувати ще</button></div>`;
  target.querySelector('button').addEventListener('click', onRetry, { once: true });
}

/** Перерисовать колію и график под новую ширину (без перещёлкивания табло) */
export function renderTracks(b) { const s = summarize(b); renderRail(b, s); renderChart(b, s); }
