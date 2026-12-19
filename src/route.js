// «Маршрут до фіналу» на головній: сума банки (флапи), карта станцій з «Тарпаном», пасажири, посадка й мій квиток.
// Дані — src/donate.js, конфіг станцій — supabase/functions/_shared/donate-route.js.
import { getRoute, isUnlocked, STATIONS, GOAL_UAH, trainPos, nowMs, getTicket, myTicket, wagonOf, stationName, tierAtLeast } from './donate.js';
import { track } from './analytics.js';
import { setFlaps, flapsLoading } from './flap.js';
import { icons } from './icons.js';
import { plural, errorNotice } from './board.js';
import { sound, vibrate } from './sound.js';

const $ = (s, r = document) => r.querySelector(s);
const NB = '\u00A0';
const nf = new Intl.NumberFormat('uk-UA');
const uah = (n) => nf.format(n).replace(/\s/g, NB);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1); // «Сніг і гірлянди…» після двокрапки
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ddmm = (iso) => { const d = new Date(new Date(iso).getTime() + 2 * 3600e3); return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`; }; // shortcut: зима UTC+2, як у board.js
const FALLBACK = '2027-01-03T23:59:00+02:00';

let route = null;
let paxAll = false;
let inited = false;
let routeStarted = false;
let routeLoad = null;
let routeIo = null;

export function ensureRouteLoaded() {
  if (!routeStarted) {
    routeStarted = true;
    routeIo?.disconnect();
    if (!route) renderStops(null);
    routeLoad = load();
  }
  return routeLoad || Promise.resolve();
}

export function initRoute({ eager = false } = {}) {
  if (!inited) {
    inited = true;
    flapsLoading($('[data-flap="jar"]'));
    bindBoarding();
    // Аналітика: відкриття маршруту рахує watchSections({ route: '#marshrut' }) у src/analytics.js (гілка аналітики).
    // Тут лише track('train_click' | 'ticket_code' | 'jar_open' | 'ticket_issued' | 'ticket_share').
    // Дані — коли секція близько (або одразу, якщо є квиток чи хеш веде до маршруту або нижче)
    routeIo = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) ensureRouteLoaded(); }, { rootMargin: '600px' });
    routeIo.observe($('[data-route]'));
    renderMyTicket();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && route) { load(); pollTicket(); } });
    addEventListener('resize', () => placeTrain());
  }
  const HASHES = ['#marshrut', '#banka', '#gra', '#rekordy', '#avenue'];
  if (eager || myTicket.get() || HASHES.includes(location.hash)) return ensureRouteLoaded();
  return Promise.resolve();
}

let loading = null;
function load() {
  return (loading ||= getRoute().then((r) => {
    route = r;
    renderJar(r); renderStops(r); renderPax(r); renderMyTicket();
  }).catch(() => {
    const st = $('[data-route-state]');
    st.innerHTML = '<i class="lamp-dot lamp-dot--red"></i><span>Немає зв’язку</span>';
    errorNotice($('[data-route-meta]'), () => { $('[data-route-meta]').textContent = ''; load(); }, 'Банка не відповідає');
  }).finally(() => { loading = null; }));
}

function renderJar(r) {
  if (!r.totalUah && !r.linked) { // сума банки прихована, а токена ще нема: не показуємо «0 ₴», поки не знаємо правди
    $('[data-route-state]').innerHTML = '<i class="lamp-dot lamp-dot--amber"></i><span>Підключаємо банку</span>';
    $('[data-route-meta]').innerHTML = `Ціль ${uah(GOAL_UAH)}${NB}₴ до${NB}фіналу. Перша станція ${esc(STATIONS[1].name)} на${NB}${uah(STATIONS[1].uah)}${NB}₴: ${esc(lower(STATIONS[1].text))}`;
    return;
  }
  setFlaps($('[data-flap="jar"]'), uah(r.totalUah).replace(new RegExp(NB, 'g'), ' '), { label: `${uah(r.totalUah)} гривень у банці` });
  const pct = Math.min(1, r.totalUah / GOAL_UAH);
  requestAnimationFrame(() => { $('[data-route-bar]').style.transform = `scaleX(${pct.toFixed(4)})`; });
  const st = $('[data-route-state]');
  st.innerHTML = r.fromCache ? '<i class="lamp-dot lamp-dot--amber"></i><span>Офлайн</span>' : '<i class="lamp-dot"></i><span>Наживо</span>';
  const next = STATIONS.find((s) => !isUnlocked(s.id, r));
  const pctLabel = pct > 0 && pct < 0.01 ? (pct * 100).toFixed(1).replace('.', ',') : String(Math.floor(pct * 100));
  $('[data-route-meta]').innerHTML = next
    ? `${pctLabel}% від${NB}${uah(GOAL_UAH)}${NB}₴, до${NB}фіналу ще ${uah(Math.max(0, GOAL_UAH - r.totalUah))}${NB}₴.<br>Наступна станція ${esc(next.name)}, ще ${uah(Math.max(0, next.uah - r.totalUah))}${NB}₴: ${esc(lower(next.text))}`
    : `Доїхали до${NB}Києва! ${uah(r.totalUah)}${NB}₴. Дякую кожному пасажиру`;
}

function renderStops(r) {
  const ol = $('[data-tmap-stops]');
  ol.innerHTML = STATIONS.map((s, i) => {
    const open = r ? isUnlocked(s.id, r) : i === 0;
    const when = s.uah ? `Відкриється на${NB}${uah(s.uah)}${NB}₴${s.at ? ` або ${ddmm(s.at)}` : ''}` : 'Відправлення';
    return `<li class="tstop${open ? ' tstop--open' : ''}" data-stop="${s.id}">
      <i class="tstop__dot" aria-hidden="true"></i>
      <div class="tstop__body">
        <p class="tstop__head"><b class="tstop__name">${esc(s.name)}</b><span class="tstop__uah">${s.uah ? `${uah(s.uah)}${NB}₴` : 'старт'}</span></p>
        <p class="tstop__title">${esc(s.title)}</p>
        <p class="tstop__text">${esc(s.text)}</p>
        <p class="tstop__when label ${open ? 'label--green' : ''}">${open ? (i ? 'Відкрито для всіх' : 'Потяг на пероні') : when}</p>
      </div></li>`;
  }).join('');
  placeTrain();
}

/** «Тарпан» між станціями: інтерполяція між центрами точок (рядки різної висоти). */
function placeTrain() {
  const dots = [...document.querySelectorAll('.tstop__dot')];
  if (!dots.length) return;
  const rail = $('.tmap__rail').getBoundingClientRect();
  if (!rail.height) return;
  const ys = dots.map((d) => { const b = d.getBoundingClientRect(); return b.top + b.height / 2 - rail.top; });
  const pos = route ? trainPos(route.totalUah, nowMs()) : 0;
  const k = Math.min(ys.length - 1, Math.floor(pos)), f = pos - k;
  const y = k >= ys.length - 1 ? ys[ys.length - 1] : ys[k] + (ys[k + 1] - ys[k]) * f;
  $('[data-tmap-train]').style.transform = `translate(-50%, ${y.toFixed(1)}px) translateY(-50%)`;
  $('[data-tmap-done]').style.height = `${Math.max(0, y - ys[0]).toFixed(1)}px`;
  $('.tmap__rail').style.setProperty('--top', `${ys[0].toFixed(1)}px`);
  $('.tmap__rail').style.setProperty('--bottom', `${(rail.height - ys[ys.length - 1]).toFixed(1)}px`);
}

function renderPax(r) {
  const list = $('[data-pax-list]'), meta = $('[data-pax-meta]'), more = $('[data-pax-more]');
  const p = r.passengers;
  meta.textContent = r.count ? `${nf.format(r.count)} ${plural(r.count, 'донат', 'донати', 'донатів')} у${NB}банці` : '';
  if (!p.length) {
    list.innerHTML = `<li class="pax__empty">${r.linked ? `Вагон ще порожній. Перше місце твоє.` : `Іменні квитки з’являться тут, щойно банку підключать до${NB}сайту. Код можна взяти вже зараз, він збережеться.`}</li>`;
    more.hidden = true;
    return;
  }
  const LIMIT = 40;
  const legends = p.filter((x) => x.tier === 'legend');
  const rest = p.filter((x) => x.tier !== 'legend');
  const shownRest = paxAll ? rest : rest.slice(-LIMIT).reverse(); // останні сіли — першими
  const renderItem = (x) => {
    const cls = x.tier && x.tier !== 'honor' ? ` pax__item--${x.tier}` : '';
    const title = x.tier === 'legend' ? ': Головний спонсор рейсу'
      : x.tier === 'vip' ? ': VIP-машиніст у 3D-грі'
      : x.tier === 'gold' ? ': Золотий вагон у грі'
      : x.tier === 'wagon' ? ': нік на розтяжці над коліями в грі' : '';
    const badge = x.tier === 'legend' ? `<span class="pax__role">${icons.crown} Головний спонсор</span>`
      : x.tier === 'vip' ? `<span class="pax__tag" aria-hidden="true">${icons.star}</span>`
      : tierAtLeast(x.tier, 'wagon') ? `<span class="pax__tag">${icons.train}<span class="sr-only">нік на розтяжці в грі</span></span>` : '';
    return `<li class="pax__item${cls}" title="${esc(x.nick)}${title}">
      <span class="pax__seat">№${x.seat}</span><span class="pax__nick">${esc(x.nick)}</span>${badge}</li>`;
  };
  list.innerHTML = [...legends.reverse(), ...shownRest].map(renderItem).join('');
  more.hidden = paxAll || rest.length <= LIMIT;
  more.textContent = `Показати всіх (${nf.format(p.length)})`;
}

// ---------- Посадка ----------
function bindBoarding() {
  $('[data-pax-more]').addEventListener('click', () => { paxAll = true; renderPax(route); });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-board-open]')) openBoard();
    if (e.target.closest('[data-card-open]')) setTimeout(pollTicket, 60e3); // переказ іде хвилину-дві — перевіримо квиток
  });
  addEventListener('zk:ticket-updated', () => { renderMyTicket(); setTimeout(pollTicket, 60e3); });
}

/** Посадка тепер об’єднана з карткою донату в 1 крок. */
export function openBoard() {
  import('./card.js').then((m) => m.openCard({ from: 'board' }));
  track('train_click', { from: 'site' });
}

// ---------- Мій квиток ----------
let pollT = 0;
async function pollTicket() {
  const t = myTicket.get();
  clearTimeout(pollT);
  if (!t || t.status === 'boarded' || document.hidden) return;
  try {
    const r = await getTicket(t.code);
    myTicket.set({ ...t, ...r });
    if (r.status === 'boarded' && t.status !== 'boarded') { if (navigator.userActivation?.hasBeenActive) { sound.chime(); vibrate([10, 40, 10, 40, 10]); } track('ticket_issued'); }
    renderMyTicket();
  } catch (e) {
    if (e.code === 'not_found' || e.code === 'bad_device') { myTicket.set(null); renderMyTicket(); return; } // інший телефон / база почищена
  }
  if (myTicket.get()?.status !== 'boarded') pollT = setTimeout(pollTicket, 60e3);
}

let polled = false;
function renderMyTicket() {
  const box = $('[data-myticket]'), t = myTicket.get();
  box.hidden = !t;
  if (!t) return;
  if (!polled) { polled = true; pollTicket(); }
  if (t.status === 'boarded') {
    const { wagon, place } = wagonOf(t.seat);
    box.innerHTML = `<div class="ticket pass">
      <div class="ticket__head"><span class="label label--shirt">«Тарпан» · Лозова → Фінал</span><span class="label">${esc(t.code)}</span></div>
      <p class="pass__seat"><b>${t.seat}</b><span>-й пасажир</span></p>
      <p class="pass__nick" title="${esc(t.nick)}">${esc(t.nick)}</p>
      <dl class="pass__grid"><div><dt class="label">Вагон</dt><dd>${wagon}</dd></div><div><dt class="label">Місце</dt><dd>${place}</dd></div><div><dt class="label">Посадка</dt><dd>${esc(stationName(t.station))}</dd></div></dl>
      <p class="pass__tier">${icons.train}<span>${{
        legend: `Головний спонсор · супер-скін «Прайм» + іменний «Тарпан» у${NB}грі`,
        vip: `VIP-машиніст · скін «VIP Золото» + золота розтяжка у${NB}грі`,
        gold: `Золотий вагон · золота розтяжка у${NB}3D-грі та золота картка`,
        wagon: `Почесний пасажир. Твій нік на${NB}розтяжці над коліями в${NB}грі`,
      }[t.tier] || 'Почесний пасажир'}</span></p>
      <div class="ticket__perf" aria-hidden="true"></div>
      <button class="btn btn--primary btn--block" type="button" data-story="pass">${icons.share}Поділитися квитком</button>
    </div>`;
    return;
  }
  const linked = t.linked ?? route?.linked;
  box.innerHTML = `<div class="notice notice--wait">
    <i class="lamp-dot lamp-dot--amber"></i>
    <p class="notice__title">${t.status === 'small' ? `Переказ дійшов, дякую!` : `Квиток ${esc(t.code)} чекає на${NB}переказ`}</p>
    <p class="notice__text">${t.status === 'small'
      ? `Іменний квиток від${NB}50${NB}₴ разом. Можна докинути з${NB}тим самим кодом ${esc(t.code)}.`
      : linked === false
        ? `Квитки видаємо, щойно банку підключать до${NB}сайту. Код збережено на${NB}цьому телефоні, квиток з’явиться сам.`
        : `Квиток з’явиться тут за${NB}хвилину-дві після переказу. Код ${esc(t.code)} у${NB}коментарі.`}</p>
    <button class="btn btn--secondary btn--sm" type="button" data-card-open="ticket">${icons.heart}${t.status === 'small' ? 'Докинути' : 'Поповнити банку'}</button>
  </div>`;
}

/** Дані для картинки-квитка (main.js → story.js). */
export const passData = () => { const t = myTicket.get(); return t?.status === 'boarded' ? { ...t, ...wagonOf(t.seat), stationName: stationName(t.station) } : null; };
