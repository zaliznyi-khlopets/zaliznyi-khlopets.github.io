import { api, myForecast, mode, now } from './data.js';
import { WINTER } from './season.js';
if (WINTER) document.documentElement.dataset.winter = '1';
import { track, trackPageOpen, watchSections } from './analytics.js';
import { initPwa } from './pwa.js';
import { icons } from './icons.js';
import { config } from './config.js';
import { sound } from './sound.js';
import { boardLoading, renderBoard, renderTracks, startCountdown, errorNotice, summarize } from './board.js';
import { initForecast, setClosed } from './forecast.js';
// Маршрут и рекорды — ниже первого экрана: отдельные чанки, грузятся после первого кадра
let routeMod = null;

const $ = (s, r = document) => r.querySelector(s);
let board = null;
// Всё, что ниже первого экрана, — отдельными задачами после первого кадра: короче длинные задачи на загрузке (TBT)
const later = (fn) => (window.requestIdleCallback ? requestIdleCallback(() => fn(), { timeout: 2000 }) : setTimeout(fn, 50));

// ---------- Иконки в разметке ----------
const putIcons = (root) => root.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icons[el.dataset.icon] || ''; });
putIcons($('.hero'));
later(() => putIcons(document)); // ниже первого экрана — после первого кадра

// ---------- Звук ----------
const soundBtn = $('[data-sound]');
const paintSound = (on) => {
  soundBtn.innerHTML = on ? icons.soundOn : icons.soundOff;
  soundBtn.setAttribute('aria-pressed', on);
  soundBtn.setAttribute('aria-label', on ? 'Вимкнути звук табло' : 'Увімкнути звук табло');
};
paintSound(sound.enabled);
sound.onChange(paintSound);
soundBtn.addEventListener('click', () => { sound.set(!sound.enabled); sound.click(); });
addEventListener('pointerdown', () => sound.unlock(), { once: true, capture: true });

// ---------- Шапка: плашка появляется после первого экрана ----------
const topbar = $('[data-topbar]');
new IntersectionObserver(([e]) => topbar.toggleAttribute('data-solid', !e.isIntersecting), { rootMargin: '-80px 0px 0px 0px' }).observe($('.hero__board'));

// Прогрес прокрутки сторінки в шапці
let scrollRaf = 0;
const paintScroll = () => {
  scrollRaf = 0;
  const max = document.documentElement.scrollHeight - innerHeight;
  topbar.style.setProperty('--scroll', max > 0 ? Math.min(1, Math.max(0, scrollY / max)).toFixed(4) : '0');
};
addEventListener('scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(paintScroll); }, { passive: true });
paintScroll();

// М'який відблиск під курсором на десктопі
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  let glowRaf = 0, lastE = null;
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest('[data-glow]');
    if (!el) return;
    lastE = { el, x: e.clientX, y: e.clientY };
    if (!glowRaf) {
      glowRaf = requestAnimationFrame(() => {
        glowRaf = 0;
        if (!lastE) return;
        const r = lastE.el.getBoundingClientRect();
        lastE.el.style.setProperty('--mx', `${Math.round(lastE.x - r.left)}px`);
        lastE.el.style.setProperty('--my', `${Math.round(lastE.y - r.top)}px`);
      });
    }
  }, { passive: true });
}

// ---------- Появление блоков: маска + сдвиг, стаггер ----------
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (!e.isIntersecting) return;
  e.target.setAttribute('data-in', '');
  io.unobserve(e.target);
}), { rootMargin: '0px 0px -12% 0px' });
later(() => document.querySelectorAll('.reveal').forEach((el) => {
  const siblings = el.parentElement.querySelectorAll(':scope > .reveal');
  el.style.setProperty('--d', `${[...siblings].indexOf(el) * 60}ms`);
  io.observe(el);
}));

// ---------- Соцсети и поддержка ----------
later(() => $('[data-socials]').innerHTML = config.socials.filter((s) => s.url).map((s) =>
  `<li><a href="${s.url}" target="_blank" rel="noopener me">${icons[s.id]}<span>${s.label}${s.handle ? ` <span class="field__opt">${s.handle}</span>` : ''}</span></a></li>`).join(''));

// ---------- Табло ----------
const stateKey = (b) => JSON.stringify([b.weighIns, b.finaleAt, b.forecastOpen, b.resultPublished, !!b.fromCache]);
function applyFinale(b) {
  const started = startCountdown(b.finaleAt, () => setClosed());
  if (!b.forecastOpen || started) setClosed({ resultPublished: b.resultPublished });
}

async function loadBoard() {
  // Повторный визит: вес с прошлого раза сразу, без «загружается»; свежий ответ перещёлкнет табло, если изменилось
  const cached = !board && api.cachedBoard();
  if (cached) renderBoard(cached); else if (!board) boardLoading();
  try {
    const b = await api.getBoard();
    const same = cached && stateKey(b) === stateKey(cached);
    board = b;
    const s = same ? summarize(b) : renderBoard(b);
    applyFinale(board);
    return s;
  } catch {
    $('[data-hero-status]').innerHTML = '<i class="lamp-dot lamp-dot--red"></i><span>Немає зв’язку</span>';
    errorNotice($('[data-tablo-note]'), () => { $('[data-tablo-note]').textContent = ''; loadBoard(); });
    return null;
  }
}

const avenue = $('[data-avenue]'), avenueBtn = $('[data-avenue-toggle]'), avenuePill = $('[data-avenue-pill]');
const setAvenueOpen = (open) => {
  avenueBtn.setAttribute('aria-expanded', open);
  avenue.toggleAttribute('data-open', open);
  if (avenuePill) avenuePill.textContent = open ? 'Згорнути' : 'Хто зробив сайт?';
};

const headerOffset = () => Math.ceil((topbar?.getBoundingClientRect().height || 72) + 12);
function revealSection(el) {
  const root = el.closest('.section, .footer') || el;
  for (const node of new Set([el, root, ...root.querySelectorAll('.reveal')])) {
    node.setAttribute('data-in', '');
  }
}
function scrollToTarget(el, { smooth = true, center = false } = {}) {
  if (!el) return;
  revealSection(el);
  const rect = el.getBoundingClientRect();
  const off = center ? Math.max(headerOffset(), (innerHeight - rect.height) / 2) : headerOffset();
  const top = Math.max(0, Math.round(rect.top + scrollY - off));
  const useSmooth = smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top, behavior: useSmooth ? 'smooth' : 'auto' });
}

const initialHash = location.hash && location.hash.length > 1 ? location.hash : '';
let userScrolled = false;
if (initialHash) {
  ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach((ev) => addEventListener(ev, () => { userScrolled = true; }, { once: true, passive: true }));
}
const hashDeadline = Date.now() + 3500;
function targetFromHash(h) {
  if (!h || h.length < 2) return null;
  try { return document.getElementById(decodeURIComponent(h.slice(1))); } catch { return null; }
}
function alignInitialHash() {
  if (!initialHash || userScrolled || Date.now() > hashDeadline) return;
  const target = targetFromHash(initialHash);
  if (!target) return;
  if (target.id === 'avenue') setAvenueOpen(true);
  scrollToTarget(target, { smooth: false, center: target.id === 'avenue' });
}

const boardReady = loadBoard();
boardReady.then((s) => initForecast({ board: s ? { startKg: board.startKg, currentKg: s.last.kg, resultPublished: board.resultPublished } : null }));
if (initialHash) {
  requestAnimationFrame(alignInitialHash);
  boardReady.then(() => requestAnimationFrame(alignInitialHash));
  document.fonts?.ready?.then(() => requestAnimationFrame(alignInitialHash));
  import('./records.js').then((m) => m.initRecords({ eager: true })).then(() => requestAnimationFrame(alignInitialHash));
  import('./route.js').then((m) => { routeMod = m; return m.initRoute({ eager: true }); }).then(() => requestAnimationFrame(alignInitialHash));
  import('./event.js').then((m) => m.initEvent()).then(() => requestAnimationFrame(alignInitialHash));
} else {
  later(() => import('./records.js').then((m) => m.initRecords()));
  later(() => import('./route.js').then((m) => { routeMod = m; m.initRoute(); }));
  later(() => import('./event.js').then((m) => m.initEvent()));
}

let rt = 0;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => board && renderTracks(board), 200); });
addEventListener('online', () => { if (!board) loadBoard(); else refreshBoard(); });

// Перечитываем табло: бот публикует вес по расписанию, сайт узнаёт о нём только так (docs/DATA.md).
// В ночь эфира (вс 19:00 – пн 01:59 по Киеву) — каждые 3 мин, иначе — каждые 15; и при возврате на вкладку.
async function refreshBoard() {
  if (!board || document.hidden) return;
  try {
    const b = await api.getBoard();
    if (stateKey(b) === stateKey(board)) return;
    board = b;
    renderBoard(b); // табло перещёлкнется на новый вес у всех, кто смотрит
    applyFinale(b);
  } catch { /* остаётся последнее табло */ }
}
const kyiv = () => new Date(now() + 2 * 3600e3); // shortcut: зима UTC+2, как в board.js
const isAirNight = () => { const k = kyiv(), h = k.getUTCHours(); return (k.getUTCDay() === 0 && h >= 19) || (k.getUTCDay() === 1 && h < 2); };
(function loop() { setTimeout(() => { refreshBoard(); loop(); }, isAirNight() ? 3 * 60e3 : 15 * 60e3); })();
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshBoard(); });

// Аналитика (src/analytics.js): визит с источником, секции, ключевые клики + точний скрол за якірними посиланнями
trackPageOpen('home');
initPwa({ page: 'home' });
later(() => watchSections({ tablo: '#tablo', forecast: '#prognoz', game: '#gra', route: '#marshrut', footer: '[data-footer]', avenue: '[data-avenue]' }));
document.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a?.closest('[data-socials]')) track('social_click', { s: new URL(a.href).hostname.replace(/^www\./, '') });
  if (a?.matches('[data-avenue-link]')) track('avenue_click', { where: 'footer' });
  const t = e.target.closest('[data-track]');
  if (t) track('cta_click', { id: t.dataset.track });
  if (a && !a.closest('[data-card-open], [data-avenue-jump]')) {
    const rawHash = a.getAttribute('href') || '';
    if (rawHash.startsWith('#') && rawHash.length > 1) {
      const target = targetFromHash(rawHash);
      if (target) {
        e.preventDefault();
        if (location.hash !== rawHash) history.pushState(null, '', rawHash);
        if (target.id === 'avenue') setAvenueOpen(true);
        scrollToTarget(target, { smooth: true, center: target.id === 'avenue' });
      }
    }
  }
});

addEventListener('hashchange', () => {
  const target = targetFromHash(location.hash);
  if (!target) return;
  if (target.id === 'avenue') setAvenueOpen(true);
  scrollToTarget(target, { smooth: true, center: target.id === 'avenue' });
});

// ---------- Поповнити банку: картка банки (src/card.js), модуль — на першому натисканні ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-card-open]');
  if (!b) return;
  e.preventDefault();
  import('./card.js').then((m) => m.openCard({
    from: b.dataset.cardOpen,
    board: () => (routeMod ? Promise.resolve(routeMod) : import('./route.js').then((r) => { routeMod = r; r.initRoute({ eager: true }); return r; })).then((r) => r.openBoard()),
  }));
});

// ---------- Подвал: «Зроблено в депо» раскрывается по нажатию ----------
avenueBtn.addEventListener('click', () => {
  const open = avenueBtn.getAttribute('aria-expanded') !== 'true';
  setAvenueOpen(open);
  if (open) track('cta_click', { id: 'avenue_open' });
});
$('[data-avenue-jump]')?.addEventListener('click', (e) => {
  e.preventDefault();
  setAvenueOpen(true);
  let stopped = false;
  const stop = () => { stopped = true; };
  ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach((ev) => addEventListener(ev, stop, { once: true, passive: true }));
  requestAnimationFrame(() => scrollToTarget(avenue, { smooth: true, center: true }));
  setTimeout(() => { if (!stopped) scrollToTarget(avenue, { smooth: true, center: true }); }, 340);
  track('cta_click', { id: 'avenue_header' });
});

// ---------- Картинки для сторис ----------
const sheet = $('[data-sheet]');
let storyUrl = null, storyBlob = null;
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-story]');
  if (!btn) return;
  const kind = btn.dataset.story;
  if (kind === 'board' && !board) return;
  const pass = kind === 'pass' ? routeMod?.passData() : null;
  if (kind === 'pass' && !pass) return;
  btn.dataset.loading = '';
  try {
    const { makeStory } = await import('./story.js');
    const data = kind === 'board' ? { s: summarize(board) } : pass || myForecast.get();
    storyBlob = await makeStory(kind, data);
    track('share', { k: `story_${kind}` });
    if (storyUrl) URL.revokeObjectURL(storyUrl);
    storyUrl = URL.createObjectURL(storyBlob);
    const name = { board: 'zaliznyi-khlopets-tablo.png', pass: 'zaliznyi-khlopets-kvytok.png' }[kind] || 'zaliznyi-khlopets-prognoz.png';
    $('[data-sheet-img]').src = storyUrl;
    $('[data-sheet-img]').alt = { board: 'Картинка для сторіс: табло ваги Кирила', pass: `Квиток на «Тарпан»: ${pass?.seat}-й пасажир` }[kind] || 'Картинка для сторіс: мій прогноз ваги Кирила у фіналі';
    $('#sheet-title').textContent = kind === 'pass' ? 'Мій квиток на «Тарпан»' : 'Картинка для сторіс';
    const dl = $('[data-sheet-download]'); dl.href = storyUrl; dl.download = name;
    const file = new File([storyBlob], name, { type: 'image/png' });
    $('[data-sheet-share]').hidden = !(navigator.canShare?.({ files: [file] }));
    const text = { forecast: `${config.siteUrl}/prognoz/`, pass: `Я ${pass?.seat}-й пасажир «Тарпана» до фіналу! ${config.siteUrl}/#marshrut` }[kind] || config.siteUrl;
    $('[data-sheet-share]').onclick = () => { if (kind === 'pass') track('ticket_share', { via: 'share' }); navigator.share({ files: [file], text }).catch(() => {}); };
    dl.onclick = () => { if (kind === 'pass') track('ticket_share', { via: 'png' }); };
    sheet.showModal();
  } catch {
    toast('Не вдалося намалювати картинку. Спробуй ще раз.');
  } finally { delete btn.dataset.loading; }
});
$('[data-sheet-close]').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

function toast(text) {
  const t = $('[data-toast]');
  t.textContent = text; t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 3200);
}
addEventListener('offline', () => toast('Ти офлайн. Табло оновиться, коли повернеться зв’язок.'));

// ---------- 3D-сцена перрона: лениво, если есть WebGL и не режим экономии ----------
// Старт — первое касание, скролл, клавиша или движение мыши; до этого виден постер — кадр этой же сцены (scripts/poster.mjs).
// Разбор three.js (~140 КБ gzip) и создание WebGL-контекста — длинные задачи, их не отдаём на загрузку.
// Нет WebGL — WebGLRenderer бросит ошибку, остаётся постер.
const sceneEl = $('[data-scene]');
if ('WebGLRenderingContext' in window && !navigator.connection?.saveData && !new URLSearchParams(location.search).has('no3d')) {
  const EVENTS = ['pointerdown', 'pointermove', 'scroll', 'keydown', 'touchstart'];
  const start = () => {
    EVENTS.forEach((e) => removeEventListener(e, start));
    Promise.all([import('./scene/platform.js'), boardReady])
      .then(([m, s]) => m.mountPlatform(sceneEl, s?.last.kg)) // полнота 3D-Кирилла = вес на табло
      .catch(() => { /* остаётся постер */ });
  };
  EVENTS.forEach((e) => addEventListener(e, start, { passive: true }));
}

if (mode !== 'live' && import.meta.env.DEV) console.info(`[zk] дані: ${mode}`);
