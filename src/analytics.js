// Своя аналитика: без cookies и без баннера согласия, без персональных данных (docs/ANALYTICS.md).
// Единственная точка входа: track(name, props). Всё остальное в проекте только зовёт её.
//   - visitor — случайный id в localStorage, session — случайный id вкладки (sessionStorage); на сервере visitor хешируется с перцем
//   - source — ТОЛЬКО категория (instagram | tiktok | telegram | threads | other), user agent и referrer целиком не уходят
//   - события копятся и уходят пачкой (до 25) раз в пару секунд и при закрытии страницы; любая ошибка глотается
//   - имена событий ограничены белым списком на сервере (supabase/migrations/*_analytics.sql), лишние молча отбрасываются
import { supa, mode } from './data.js';

const kv = (storage, k, v) => { try { if (v === undefined) return storage.getItem(k); storage.setItem(k, v); } catch { /* приватный режим */ } return v ?? null; };
const rid = () => (crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
const ok = (v) => /^[A-Za-z0-9_-]{8,40}$/.test(v || '');

// Тесты и разработка не пачкают /stats: на localhost шлём только с ?track=on
const q = new URLSearchParams(location.search);
const off = mode !== 'live' || (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || import.meta.env.DEV) && q.get('track') !== 'on';

let visitor = kv(localStorage, 'zk:vid'); if (!ok(visitor)) { visitor = rid(); kv(localStorage, 'zk:vid', visitor); }
let session = kv(sessionStorage, 'zk:sid'); if (!ok(session)) { session = rid(); kv(sessionStorage, 'zk:sid', session); }

/** Категория источника: вшитый браузер Threads/Instagram/TikTok/Telegram по user agent, затем utm_source, затем referrer. */
export function detectSource() {
  const ua = navigator.userAgent || '';
  const byUa = /Barcelona|Threads/i.test(ua) ? 'threads' : /Instagram/i.test(ua) ? 'instagram' : /musical_ly|BytedanceWebview|TikTok|trill/i.test(ua) ? 'tiktok' : /Telegram/i.test(ua) ? 'telegram' : null;
  const utm = (q.get('utm_source') || '').toLowerCase();
  const byUtm = /^(th|threads)/.test(utm) ? 'threads' : /^(ig|insta)/.test(utm) ? 'instagram' : /^(tt|tiktok)/.test(utm) ? 'tiktok' : /^(tg|telegram|t\.me)/.test(utm) ? 'telegram' : null;
  let host = ''; try { host = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* пусто */ }
  const byRef = /(^|\.)threads\.(net|com)$/.test(host) ? 'threads' : /(^|\.)instagram\.com$/.test(host) ? 'instagram' : /(^|\.)tiktok\.com$/.test(host) ? 'tiktok' : /(^|\.)(t\.me|telegram\.org)$/.test(host) ? 'telegram' : null;
  return { cat: byUa || byUtm || byRef || 'other', host };
}
const first = detectSource();
// Переход главная → игра внутри вкладки сохраняет источник первого входа
let source = first.cat !== 'other' ? first.cat : kv(sessionStorage, 'zk:src') || 'other';
kv(sessionStorage, 'zk:src', source);

let queue = [], timer = 0;
const body = () => JSON.stringify({ p_visitor: visitor, p_session: session, p_source: source, p_events: queue.splice(0, 25) });

function flush(final = false) {
  clearTimeout(timer); timer = 0;
  if (!queue.length) return;
  const url = `${supa.url}/rest/v1/rpc/track_events`;
  try {
    const payload = body();
    if (final && navigator.sendBeacon && !('keepalive' in Request.prototype)) { // старые вебвью: apikey только в query, без заголовков
      navigator.sendBeacon(`${url}?apikey=${supa.key}`, new Blob([payload], { type: 'application/json' }));
    } else {
      fetch(url, { method: 'POST', keepalive: true, headers: { apikey: supa.key, 'Content-Type': 'application/json' }, body: payload }).catch(() => {});
    }
  } catch { /* аналитика не ломает сайт */ }
  if (queue.length) flush(final);
}

/** Записать событие. Не блокирует, не бросает. props: до 8 ключей, значения — строка (≤40)/число/boolean, без персональных данных. */
export function track(name, props) {
  try {
    if (off) return;
    queue.push(props ? { n: name, p: props } : { n: name });
    if (queue.length >= 20) flush();
    else if (!timer) timer = setTimeout(flush, 2500);
  } catch { /* молча */ }
}

addEventListener('pagehide', () => flush(true));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });

/** Открытие страницы: источник/utm/реферер-хост (только домен) и тип экрана. */
export function trackPageOpen(page) {
  const cut = (v) => (v ? String(v).toLowerCase().slice(0, 40) : undefined);
  const props = { p: page, d: matchMedia('(pointer: coarse)').matches ? 'm' : 'd' };
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) props.pwa = true;
  if (first.host && first.host !== location.hostname) props.ref = cut(first.host);
  for (const [k, p] of [['utm_s', 'utm_source'], ['utm_m', 'utm_medium'], ['utm_c', 'utm_campaign']]) if (cut(q.get(p))) props[k] = cut(q.get(p));
  track('page_open', props);
}

/** Один раз за загрузку страницы: «доскроллил до секции». map = { имя: css-селектор }, отсутствующие секции пропускаются. */
export function watchSections(map) {
  if (off || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    track('section_view', { s: e.target.dataset.zkSection });
  }), { threshold: 0.25 });
  for (const [name, sel] of Object.entries(map)) {
    const el = document.querySelector(sel);
    if (el) { el.dataset.zkSection = name; io.observe(el); }
  }
}
