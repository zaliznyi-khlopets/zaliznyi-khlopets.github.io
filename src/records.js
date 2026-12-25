// «Рейс дня»: таблицы рекордов за сутки и неделю. Данные — RPC S2 (фильтр мата и отсев невозможного — на сервере).
import { api } from './data.js';
import { icons } from './icons.js';
import { errorNotice } from './board.js';

const $ = (s, r = document) => r.querySelector(s);
const cache = {};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtBoardKg = (kg) => new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 }).format(Number(kg) || 0);

let recordsInited = false;
let recordsIo = null;
let activePeriod = 'day';
let loadSeq = 0;

export function initRecords({ eager = false } = {}) {
  if (!recordsInited) {
    recordsInited = true;
    const tabs = [...document.querySelectorAll('[data-period]')];
    const select = (tab, focus) => {
      recordsIo?.disconnect();
      tabs.forEach((t) => { const on = t === tab; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
      $('[data-records-panel]').setAttribute('aria-labelledby', tab.id);
      if (focus) tab.focus();
      load(tab.dataset.period);
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', (e) => {
        const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (d) { e.preventDefault(); select(tabs[(i + d + tabs.length) % tabs.length], true); }
      });
    });
    // Грузим, когда блок рядом с экраном (або одразу при переході на #rekordy)
    recordsIo = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { recordsIo.disconnect(); load('day'); } }, { rootMargin: '300px' });
    recordsIo.observe($('[data-records]'));
  }
  if (eager || location.hash === '#rekordy') {
    recordsIo?.disconnect();
    return load(activePeriod);
  }
  return Promise.resolve();
}

async function load(period, { force = false } = {}) {
  const panel = $('[data-records-panel]');
  if (!panel) return;
  activePeriod = period;
  const seq = ++loadSeq;
  if (force) delete cache[period];
  if (cache[period]) {
    render(panel, cache[period], period);
    return;
  }
  panel.innerHTML = skeleton();
  try {
    const rows = await api.getRecords(period);
    const list = Array.isArray(rows) ? rows : [];
    cache[period] = list;
    if (seq !== loadSeq || period !== activePeriod) return;
    render(panel, list, period);
  } catch {
    if (seq !== loadSeq || period !== activePeriod) return;
    panel.innerHTML = '<div class="empty empty--error"></div>';
    errorNotice(panel.firstChild, () => load(period, { force: true }), 'Рекорди не завантажились');
  }
}

function skeleton() {
  return `<div class="rboard" aria-busy="true"><ol class="rboard__list">${Array.from({ length: 5 }, (_, i) => `<li class="rrow rrow--skel"><span class="rrow__rank"><span class="skel" style="width:22px;height:22px;border-radius:50%"></span></span><div class="rrow__who"><span class="skel" style="width:${46 + ((i * 37) % 38)}%"></span><span class="skel" style="width:58px;height:10px;margin-top:4px"></span></div><span class="rrow__kg"><span class="skel" style="width:68px;height:18px"></span></span></li>`).join('')}</ol></div>`;
}

function tierBadge(r) {
  const t = r.tier || (r.honor ? 'honor' : null);
  if (!t) return '';
  if (t === 'legend') return `<span class="honor honor--legend" title="Головний спонсор рейсу">${icons.crown}<span class="sr-only">Головний спонсор: </span></span>`;
  if (t === 'vip') return `<span class="honor honor--vip" title="VIP-машиніст">${icons.star}<span class="sr-only">VIP-машиніст: </span></span>`;
  if (t === 'gold') return `<span class="honor honor--gold" title="Золотий вагон">${icons.ticket}<span class="sr-only">Золотий вагон: </span></span>`;
  return `<span class="honor" title="Почесний пасажир">${icons.ticket}<span class="sr-only">Почесний пасажир: </span></span>`;
}

function render(panel, rows, period) {
  if (!rows.length) {
    panel.innerHTML = `<div class="empty"><span class="empty__ico">${icons.train}</span>
      <p class="empty__title">${period === 'day' ? 'Сьогодні ще ніхто не доїхав до Нового життя' : 'Цього тижня рейс ще порожній'}</p>
      <p class="empty__text">Перший, хто скине за мене найбільше, стане тут машиністом ${period === 'day' ? 'дня' : 'тижня'}.</p>
      <a class="btn btn--primary btn--sm" href="/game/">${icons.play}Сісти в потяг</a></div>`;
    return;
  }
  panel.innerHTML = `<div class="rboard">
    <div class="rboard__head" aria-hidden="true"><span>№</span><span>Гравець</span><span class="rboard__h-kg">Результат</span></div>
    <ol class="rboard__list">${rows.map((r, i) => {
      const rank = i + 1;
      const topCls = rank <= 3 ? ` rrow--top${rank}` : '';
      const rankHtml = rank <= 3
        ? `<span class="rmedal rmedal--${rank}">${rank}</span>`
        : String(rank).padStart(2, '0');
      const distKm = ((Number(r.distanceM) || 0) / 1000).toLocaleString('uk-UA', { maximumFractionDigits: 1 });
      return `<li class="rrow${topCls}">
        <span class="rrow__rank">${rankHtml}</span>
        <div class="rrow__who" title="${esc(r.nick)}${r.honor ? ': Пасажир «Тарпана»' : ''}">
          <span class="rrow__nick">${tierBadge(r)}<span class="rrow__name">${esc(r.nick)}</span></span>
          <span class="rrow__meta">${distKm}&nbsp;км</span>
        </div>
        <span class="rrow__kg">−${fmtBoardKg(r.kg)}<span class="rrow__unit">кг</span></span>
      </li>`;
    }).join('')}</ol>
  </div>`;
}
