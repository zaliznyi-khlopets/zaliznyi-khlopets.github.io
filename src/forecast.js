// Прогноз финального веса: ползунок-рейка, ник, «закомпостувати», гистограмма народного прогноза.
import { api, myForecast, DataError, mode } from './data.js';
import { track } from './analytics.js';
import { setFlaps, fmtKg } from './flap.js';
import { sound, vibrate } from './sound.js';
import { plural, errorNotice } from './board.js';
import { config } from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const NBSP = ' ';
let stats = null;
let crowdUnlocked = false;
let startKg = config.startKg;
let currentKg = config.startKg;

// Коды ошибок — docs/DATA.md (S2). У каждого свой текст.
const ERR = {
  closed: 'Каса вже зачинена, фінальний ефір почався.',
  already_submitted: 'З цього телефона квиток уже закомпостовано, ось він.',
  already_voted: 'З цього пристрою вже зроблено прогноз. Один голос на людину.',
  ip_limit: 'З цієї мережі вже досягнуто ліміт прогнозів. Один голос на людину.',
  nick_taken: 'Цей нік уже використано. Один прогноз на людину.',
  nick_rejected: 'Цей нік не підійде, спробуй інший.',
  nick_chars: 'Цей нік не підійде, спробуй інший.',
  nick_too_long: 'Нік має бути до 20 символів.',
  nick_empty: 'Нік порожній. Напиши хоч щось або зітри поле.',
  bad_weight: 'Вага має бути від 60 до 250 кг.',
  bad_device: 'Не вдалося впізнати телефон. Онови сторінку і спробуй ще.',
  busy: 'На касі черга. Спробуй ще раз за хвилину.',
  network: 'Немає зв’язку. Перевір інтернет і натисни ще раз.',
  server: 'Щось пішло не так на сервері. Спробуй за кілька хвилин.',
};
const isNickErr = (c) => c?.startsWith('nick_');

export function initForecast({ board }) {
  startKg = board?.startKg ?? startKg;
  currentKg = board?.currentKg ?? currentKg;
  const range = $('[data-forecast-range]');
  const flap = $('[data-flap="forecast"]');
  const form = $('[data-forecast-form]');
  const nick = $('[data-forecast-nick]');

  const show = (kg, animate) => {
    range.style.setProperty('--p', ((kg - range.min) / (range.max - range.min)) * 100 + '%');
    range.setAttribute('aria-valuetext', `${kg} ${plural(kg, 'кілограм', 'кілограми', 'кілограмів')}`);
    setFlaps(flap, String(kg), { animate });
    const diff = startKg - kg;
    $('[data-forecast-hint]').textContent = kg > currentKg
      ? `Більше, ніж зараз (${fmtKg(currentKg)}${NBSP}кг). Сміливо.`
      : `Мінус ${diff}${NBSP}кг від старту`;
    highlightMine(kg);
  };
  show(Number(range.value), false);

  let raf = 0;
  range.addEventListener('input', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => show(Number(range.value), false));
    sound.click();
  });
  range.addEventListener('change', () => vibrate(8));

  // Ник проверяет сервер (фильтр мата), по паузе в наборе и при уходе с поля
  let nickTimer = 0, nickSeq = 0;
  const checkNick = async () => {
    const v = nick.value.trim();
    if (!v) return;
    const seq = ++nickSeq;
    const r = await api.checkNick(v);
    if (seq !== nickSeq || nick.value.trim() !== v) return;
    if (isNickErr(r.error)) fail(r.error, null, false);
  };
  nick.addEventListener('input', () => {
    nick.removeAttribute('aria-invalid'); $('[data-forecast-error]').hidden = true;
    clearTimeout(nickTimer); nickTimer = setTimeout(checkNick, 600);
  });
  nick.addEventListener('blur', () => { clearTimeout(nickTimer); checkNick(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kg = Number(range.value);
    let n = nick.value.trim().replace(/\s+/g, ' ');
    // якщо ввели латинський handle без @ (типу lozova_fan) — додаємо @ самі, щоб Кирило міг знайти переможця
    if (n && !n.startsWith('@') && /^[a-zA-Z0-9._]{2,19}$/.test(n)) n = '@' + n;
    if (n.length > 20) return fail('nick_too_long');
    const btn = $('[data-forecast-submit]');
    btn.dataset.loading = ''; btn.setAttribute('aria-disabled', 'true');
    $('[data-btn-text]', btn).textContent = 'Компостуємо…';
    try {
      const res = await api.submitForecast({ kg, nick: n });
      myForecast.set({ kg: res.kg, nick: res.nick || '', at: new Date().toISOString() });
      track('forecast_submit');
      sound.chime(); vibrate([10, 40, 10]);
      showDone(true);
      if (crowdUnlocked) refreshCrowd();
    } catch (err) {
      const code = err instanceof DataError ? err.code : 'server';
      if (code === 'already_submitted' && err.forecast) { myForecast.set({ ...err.forecast, at: new Date().toISOString() }); showDone(true); return; }
      fail(code);
    } finally {
      delete btn.dataset.loading; btn.removeAttribute('aria-disabled');
      $('[data-btn-text]', btn).textContent = 'Закомпостувати квиток';
    }
  });

  function fail(code, text, focus = true) {
    const el = $('[data-forecast-error]');
    el.textContent = text || ERR[code] || ERR.server;
    el.hidden = false;
    if (isNickErr(code)) { nick.setAttribute('aria-invalid', 'true'); if (focus) nick.focus(); }
    if (code === 'closed') setClosed();
    vibrate(30);
  }

  if (myForecast.get()) showDone(false);
  // Сервер — источник правды: прогноз этого устройства мог быть сделан до очистки кеша страницы
  if (mode === 'live') api.getMyForecast().then((f) => {
    if (f) { myForecast.set(f); showDone(false); }
    else if (myForecast.get() && $('[data-forecast-closed]').hidden) {
      myForecast.set(null);
      $('[data-forecast-done]').hidden = true;
      $('[data-ticket-no]').textContent = 'Лозова → Нове життя';
      form.hidden = false;
    }
  }).catch(() => {});
  if (board?.resultPublished) unlockCrowd();
}

function showDone(focus) {
  const mine = myForecast.get();
  if (!mine) return;
  $('[data-forecast-form]').hidden = true;
  const done = $('[data-forecast-done]');
  done.hidden = false;
  $('[data-mine-kg]').textContent = mine.kg;
  $('[data-mine-note]').innerHTML = currentKg <= 145
    ? `${mine.nick ? `${escapeHtml(mine.nick)}, п` : 'П'}ісля 11&nbsp;ефіру на&nbsp;табло ${fmtKg(currentKg)}&nbsp;кг. До&nbsp;3&nbsp;січня&nbsp;— тиша без камер. Твій прогноз у&nbsp;грі: кидай у&nbsp;сторіс і&nbsp;спитай друзів, хто ближче.`
    : mine.nick
      ? `${escapeHtml(mine.nick)}, побачимось на&nbsp;фіналі 3&nbsp;січня. На&nbsp;того, хто вгадає найточніше, чекає особистий сюрприз від Кирила.`
      : 'Побачимось на&nbsp;фіналі 3&nbsp;січня. Квиток збережено на&nbsp;цьому телефоні.';
  $('[data-ticket-no]').textContent = `Квиток № ${String(Math.abs(hash(mine.at)) % 100000).padStart(5, '0')}`;
  highlightMine(mine.kg);
  // без preventScroll фокус перекручував сторінку: квиток стрибав під шапку, а «Підтримати банку» виїжджала з-під пальця
  if (focus) { done.focus({ preventScroll: true }); done.querySelector('[data-card-open]')?.scrollIntoView({ block: 'nearest' }); } // видно — не крутимо
}

export function setClosed({ resultPublished = false } = {}) {
  $('[data-forecast-form]').hidden = true;
  $('[data-forecast-closed]').hidden = false;
  const done = $('[data-forecast-done]');
  if (myForecast.get() && !resultPublished) { done.hidden = false; $('[data-forecast-closed]').hidden = true; $('[data-mine-note]').innerHTML = 'Каса зачинена, твій квиток у&nbsp;грі. Дивимось фінал на&nbsp;СТБ.'; }
  if (resultPublished) { done.hidden = true; showFinale(); unlockCrowd(); }
}

function unlockCrowd() {
  const crowd = $('[data-crowd]');
  if (!crowd) return;
  const firstUnlock = !crowdUnlocked;
  crowdUnlocked = true;
  crowd.hidden = false;
  crowd.setAttribute('data-in', '');
  if (firstUnlock) refreshCrowd();
}

// Ночь финала: итог, топ-10 угадавших и место этого телефона
async function showFinale() {
  const box = $('[data-forecast-closed]');
  try {
    const f = await api.getFinale();
    if (!f.resultPublished) return;
    const row = (x, me) => `<li class="finale__row${me ? ' finale__row--me' : ''}"><span class="finale__pos">${String(x.pos).padStart(2, '0')}</span><span class="finale__nick" title="${escapeHtml(x.nick)}">${escapeHtml(x.nick)}</span><span class="finale__kg">${fmtKg(x.kg)}</span><span class="finale__diff">±${fmtKg(x.diff)}</span></li>`;
    box.innerHTML = `<p class="label label--shirt">Фінал. Табло зупинилось</p>
      <p class="forecast__mine">${fmtKg(f.resultKg)}&nbsp;<span class="board__unit">кг</span></p>
      <p class="lead">Мінус ${fmtKg(startKg - f.resultKg)}&nbsp;кг від старту. ${f.total.toLocaleString('uk-UA')} ${plural(f.total, 'квиток', 'квитки', 'квитків')} у&nbsp;народному прогнозі.</p>
      ${f.top.length ? `<p class="label">Топ-${f.top.length} найточніших</p><ol class="finale">${f.top.map((x) => row(x)).join('')}</ol>` : ''}
      ${f.me ? `<p class="label">Твій квиток</p><ol class="finale">${row(f.me, true)}</ol>` : ''}`;
  } catch { /* остаётся «Дивимось фінал на СТБ» */ }
}

async function refreshCrowd() {
  const histo = $('[data-histo]');
  const meta = $('[data-crowd-meta]');
  if (!stats) skeleton(histo);
  try {
    stats = await api.getForecastStats();
    drawHisto(histo, meta);
  } catch {
    histo.removeAttribute('data-loading');
    meta.textContent = '';
    errorNotice(histo, refreshCrowd, 'Не вдалося порахувати квитки');
    histo.style.borderBottom = '0';
  }
}

function skeleton(histo) {
  histo.dataset.loading = '';
  histo.innerHTML = Array.from({ length: 51 }, (_, i) => `<span class="histo__bar" style="--h:${0.15 + 0.5 * Math.exp(-((i - 19) ** 2) / 120)};--d:${i * 12}ms"></span>`).join('');
}

function drawHisto(histo, meta) {
  histo.removeAttribute('data-loading');
  histo.style.borderBottom = '';
  const mine = myForecast.get();
  const byKg = new Map(stats.buckets.map((b) => [b.kg, b.n]));
  // Свой прогноз сразу виден, даже если сервер ещё не пересчитал
  const bars = [];
  for (let kg = 70; kg <= 170; kg += 2) bars.push({ kg, n: byKg.get(kg) || 0 });
  if (mine && !stats.count) {
    const slot = bars.find((b) => mine.kg >= b.kg && mine.kg < b.kg + 2 || b.kg === 170 && mine.kg >= 170);
    if (slot) slot.n = 1;
  }
  const max = Math.max(1, ...bars.map((b) => b.n));
  const count = stats.count || (mine ? 1 : 0);
  if (!count) {
    histo.innerHTML = bars.map(() => '<span class="histo__bar" style="--h:0"></span>').join('') +
      '<p class="histo__empty">Ти перший у&nbsp;черзі до&nbsp;каси. Постав свою вагу, і&nbsp;гістограма почнеться з&nbsp;тебе.</p>';
    meta.textContent = 'Ще жодного квитка';
    return;
  }
  histo.innerHTML = bars.map((b, i) => `<span class="histo__bar" data-kg="${b.kg}" style="--h:0;--d:${i * 10}ms" title="${b.kg}–${b.kg + 1} кг: ${b.n}"></span>`).join('');
  if (stats.median) {
    const left = ((stats.median - 70) / 102) * 100;
    histo.insertAdjacentHTML('beforeend', `<span class="histo__median" style="left:${left}%"><span>медіана ${fmtKg(stats.median, Number.isInteger(stats.median) ? 0 : 1)}${NBSP}кг</span></span>`);
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    histo.querySelectorAll('.histo__bar').forEach((el, i) => el.style.setProperty('--h', (bars[i].n / max).toFixed(3)));
  }));
  meta.textContent = `${count.toLocaleString('uk-UA')} ${plural(count, 'квиток', 'квитки', 'квитків')}`;
  highlightMine(mine?.kg ?? Number($('[data-forecast-range]').value));
}

function highlightMine(kg) {
  if (!crowdUnlocked) return;
  document.querySelectorAll('.histo__bar').forEach((el) => {
    const b = Number(el.dataset.kg);
    el.classList.toggle('histo__bar--mine', kg >= b && kg < b + 2);
  });
}

const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
