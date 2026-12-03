// Прогноз финального веса: ползунок-рейка, ник, «закомпостувати», гистограмма народного прогноза.
import { api, myForecast, DataError } from './data.js';
import { setFlaps, fmtKg } from './flap.js';
import { sound, vibrate } from './sound.js';
import { plural, errorNotice } from './board.js';
import { config } from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const NBSP = ' ';
let stats = null;
let startKg = config.startKg;
let currentKg = config.startKg;

const ERR = {
  closed: 'Каса вже зачинена — фінальний ефір почався.',
  duplicate: 'З цього телефона квиток уже закомпостовано.',
  nick: 'Такий нік не пропустить контролер. Спробуй інший.',
  network: 'Немає зв’язку. Перевір інтернет і натисни ще раз.',
  unavailable: 'Каса тимчасово не працює. Спробуй за кілька хвилин.',
};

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
      : `Мінус ${diff}${NBSP}кг від старту${kg <= config.goalKg ? ' — ціль виконано!' : ''}`;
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

  nick.addEventListener('input', () => { nick.removeAttribute('aria-invalid'); $('[data-forecast-error]').hidden = true; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kg = Number(range.value);
    const n = nick.value.trim().replace(/\s+/g, ' ');
    if (n && !/^[\p{L}\p{N} _.\-']{1,20}$/u.test(n)) return fail('nick', 'Лише літери, цифри, пробіл, «_», «.» і «-», до 20 символів.');
    const btn = $('[data-forecast-submit]');
    btn.dataset.loading = ''; btn.setAttribute('aria-disabled', 'true');
    $('[data-btn-text]', btn).textContent = 'Компостуємо…';
    try {
      const res = await api.submitForecast({ kg, nick: n });
      myForecast.set({ kg: res.kg, nick: res.nick || '', at: new Date().toISOString() });
      sound.chime(); vibrate([10, 40, 10]);
      showDone(true);
      refreshCrowd();
    } catch (err) {
      const code = err instanceof DataError ? err.code : 'unavailable';
      if (code === 'duplicate') { showDone(true); return; }
      fail(code);
    } finally {
      delete btn.dataset.loading; btn.removeAttribute('aria-disabled');
      $('[data-btn-text]', btn).textContent = 'Закомпостувати квиток';
    }
  });

  function fail(code, text) {
    const el = $('[data-forecast-error]');
    el.textContent = text || ERR[code] || ERR.unavailable;
    el.hidden = false;
    if (code === 'nick') { nick.setAttribute('aria-invalid', 'true'); nick.focus(); }
    if (code === 'closed') setClosed();
    vibrate(30);
  }

  if (myForecast.get()) showDone(false);
  refreshCrowd();
}

function showDone(focus) {
  const mine = myForecast.get();
  if (!mine) return;
  $('[data-forecast-form]').hidden = true;
  const done = $('[data-forecast-done]');
  done.hidden = false;
  $('[data-mine-kg]').textContent = mine.kg;
  $('[data-mine-note]').innerHTML = mine.nick
    ? `${escapeHtml(mine.nick)}, побачимось на&nbsp;фіналі. Вгадаєш —&nbsp;потрапиш у&nbsp;топ-10.`
    : 'Побачимось на&nbsp;фіналі. Квиток збережено на&nbsp;цьому телефоні.';
  $('[data-ticket-no]').textContent = `Квиток № ${String(Math.abs(hash(mine.at)) % 100000).padStart(5, '0')}`;
  highlightMine(mine.kg);
  if (focus) done.focus();
}

export function setClosed() {
  $('[data-forecast-form]').hidden = true;
  $('[data-forecast-closed]').hidden = false;
  const done = $('[data-forecast-done]');
  if (myForecast.get()) { done.hidden = false; $('[data-forecast-closed]').hidden = true; $('[data-mine-note]').innerHTML = 'Каса зачинена, твій квиток у&nbsp;грі. Дивимось фінал на&nbsp;СТБ.'; }
}

async function refreshCrowd() {
  const histo = $('[data-histo]');
  const meta = $('[data-crowd-meta]');
  if (!stats) skeleton(histo);
  try {
    stats = await api.getForecastStats();
    if (stats.closed) setClosed();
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
  if (mine && !stats.count) bars.find((b) => mine.kg >= b.kg && mine.kg < b.kg + 2 || b.kg === 170 && mine.kg >= 170).n = 1;
  const max = Math.max(1, ...bars.map((b) => b.n));
  const count = stats.count || (mine ? 1 : 0);
  if (!count) {
    histo.innerHTML = bars.map(() => '<span class="histo__bar" style="--h:0"></span>').join('') +
      '<p class="histo__empty">Ти перший у&nbsp;черзі до&nbsp;каси. Постав свою вагу —&nbsp;гістограма почнеться з&nbsp;тебе.</p>';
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
  document.querySelectorAll('.histo__bar').forEach((el) => {
    const b = Number(el.dataset.kg);
    el.classList.toggle('histo__bar--mine', kg >= b && kg < b + 2);
  });
}

const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
