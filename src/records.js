// «Рейс дня»: таблицы рекордов за сутки и неделю. Данные — RPC S2 (фильтр мата и отсев невозможного — на сервере).
import { api } from './data.js';
import { icons } from './icons.js';
import { fmtKg } from './flap.js';
import { errorNotice } from './board.js';

const $ = (s, r = document) => r.querySelector(s);
const cache = {};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let recordsInited = false;
let recordsIo = null;

export function initRecords({ eager = false } = {}) {
  if (!recordsInited) {
    recordsInited = true;
    const tabs = [...document.querySelectorAll('[data-period]')];
    const select = (tab, focus) => {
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
    return load('day');
  }
  return Promise.resolve();
}

async function load(period) {
  const panel = $('[data-records-panel]');
  if (!cache[period]) panel.innerHTML = skeleton();
  try {
    cache[period] ||= await api.getRecords(period);
    render(panel, cache[period], period);
  } catch {
    panel.innerHTML = '<div class="empty"></div>';
    errorNotice(panel.firstChild, () => load(period), 'Рекорди не завантажились');
  }
}

function skeleton() {
  return `<table class="rtable" aria-busy="true"><tbody>${Array.from({ length: 5 }, (_, i) => `<tr><td class="c-rank"><span class="skel" style="width:18px"></span></td><td><span class="skel" style="width:${50 + ((i * 37) % 40)}%"></span></td><td class="c-kg"><span class="skel" style="width:52px;margin-left:auto"></span></td></tr>`).join('')}</tbody></table>`;
}

function tierBadge(r) {
  const t = r.tier || (r.honor ? 'honor' : null);
  if (!t) return '';
  if (t === 'legend') return `<span class="honor honor--legend" title="Головний спонсор рейсу">👑<span class="sr-only">Головний спонсор: </span></span>`;
  if (t === 'vip') return `<span class="honor honor--vip" title="VIP-машиніст">★<span class="sr-only">VIP-машиніст: </span></span>`;
  if (t === 'gold') return `<span class="honor honor--gold" title="Золотий вагон">${icons.ticket}<span class="sr-only">Золотий вагон: </span></span>`;
  return `<span class="honor">${icons.ticket}<span class="sr-only">Почесний пасажир: </span></span>`;
}

function render(panel, rows, period) {
  if (!rows.length) {
    panel.innerHTML = `<div class="empty"><span class="empty__ico">${icons.train}</span>
      <p class="empty__title">${period === 'day' ? 'Сьогодні ще ніхто не доїхав до Нового життя' : 'Цього тижня рейс ще порожній'}</p>
      <p class="empty__text">Перший, хто скине за мене найбільше, стане тут машиністом дня.</p>
      <a class="btn btn--primary btn--sm" href="/game/">${icons.play}Сісти в потяг</a></div>`;
    return;
  }
  panel.innerHTML = `<table class="rtable">
    <thead><tr><th class="label c-rank" scope="col">№</th><th class="label" scope="col">Нік</th><th class="label c-dist" scope="col">Шлях</th><th class="label c-kg" scope="col">Скинув</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr class="${i < 3 ? 'is-top' : ''}">
      <td class="c-rank">${String(i + 1).padStart(2, '0')}</td>
      <td title="${esc(r.nick)}${r.honor ? ' — Пасажир «Тарпана»' : ''}">${tierBadge(r)}${esc(r.nick)}</td>
      <td class="c-dist">${(r.distanceM / 1000).toLocaleString('uk-UA', { maximumFractionDigits: 1 })}&nbsp;км</td>
      <td class="c-kg">−${fmtKg(r.kg)}</td></tr>`).join('')}</tbody></table>`;
}
