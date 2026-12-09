// «Поповнити банку» — один блок для сайту й гри: переказ за номером картки банки «На нове життя».
// Посилання send.monobank.ua зараз не працює, тож тільки картка. Нік прив'язується за кодом квитка в коментарі.
// Відкривається будь-якою кнопкою з data-card-open="<звідки>" (слухач ставить сторінка, модуль вантажиться ліниво) або openCard().
import { CARD, TIERS, myTicket } from './donate.js';
import { track } from './analytics.js';
import { icons } from './icons.js';

const NB = '\u00A0';
const groups = CARD.replace(/\D/g, '').match(/.{1,4}/g).join(' ');
let dlg = null;

/** Скопіювати текст: Clipboard API, далі execCommand зі схованого поля (вбудовані браузери Instagram/TikTok). */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* нема доступу до буфера */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  (dlg || document.body).append(ta);
  ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* старий вебвью */ }
  ta.remove();
  return ok;
}

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'sheet card-sheet';
  dlg.setAttribute('aria-labelledby', 'card-title');
  dlg.innerHTML = `<div class="sheet__inner">
    <div class="sheet__head">
      <p class="h3" id="card-title">Поповнити банку</p>
      <button class="icon-btn" type="button" data-card-close aria-label="Закрити">${icons.close}</button>
    </div>
    <p class="card-sheet__lead">Переказ на${NB}картку банки «На${NB}нове життя» з${NB}будь-якого банку. Кожна гривня штовхає «Тарпан» до${NB}фіналу.</p>
    <div class="card-num">
      <span class="label">Картка банки</span>
      <p class="card-num__digits" data-card-num translate="no">${groups.replace(/ /g, '<i> </i>')}</p>
      <button class="btn btn--primary btn--block" type="button" data-card-copy>${icons.ticket}<span data-card-copy-text>Скопіювати номер</span></button>
    </div>
    <ul class="card-sums" aria-label="Скільки переказати">
      <li><b>50${NB}₴</b><span>іменний квиток</span></li>
      <li class="card-sums__hot"><b>${TIERS.wagon}${NB}₴</b><span>твій нік у${NB}грі</span></li>
      <li><b>500${NB}₴</b><span>«Тарпан» швидше</span></li>
    </ul>
    <p class="sheet__hint">Сума будь-яка. Від${NB}${TIERS.wagon}${NB}₴ разом з${NB}одним кодом твій нік висить на${NB}розтяжці над коліями в${NB}грі.</p>
    <ol class="card-steps">
      <li>Скопіюй номер картки.</li>
      <li>Зроби переказ на${NB}картку у${NB}своєму банку.</li>
      <li data-card-step3></li>
    </ol>
    <p class="sheet__hint card-sheet__honest">Нік прив’язуємо лише за${NB}кодом у${NB}коментарі. Без коду переказ теж дійде в${NB}банку, просто без квитка.</p>
    <p class="card-toast" data-card-toast role="status" aria-live="polite"></p>
  </div>`;
  document.body.append(dlg);
  dlg.querySelector('[data-card-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) { dlg.close(); return; }
    if (e.target.closest('[data-card-copy]')) copyCard();
    if (e.target.closest('[data-card-code-copy]')) copyCode();
  });
}

function toast(text) {
  const t = dlg.querySelector('[data-card-toast]');
  t.textContent = text; t.setAttribute('data-on', '');
  clearTimeout(t._h); t._h = setTimeout(() => t.removeAttribute('data-on'), 2400);
}

async function copyCard() {
  const ok = await copyText(CARD.replace(/\D/g, ''));
  track('cta_click', { id: 'card_copy' });
  const b = dlg.querySelector('[data-card-copy-text]');
  if (ok) { b.textContent = 'Скопійовано'; clearTimeout(b._h); b._h = setTimeout(() => { b.textContent = 'Скопіювати номер'; }, 2400); toast('Скопійовано. Тепер переказ у своєму банку'); }
  else { selectNumber(); toast('Не вийшло скопіювати: номер виділено, натисни «Копіювати»'); }
}

async function copyCode() {
  const code = myTicket.get()?.code;
  if (!code) return;
  const ok = await copyText(code);
  track('cta_click', { id: 'card_code_copy' });
  toast(ok ? `Код ${code} скопійовано. Встав у коментар` : `Запиши код ${code} і встав у коментар`);
}

function selectNumber() {
  const r = document.createRange(); r.selectNodeContents(dlg.querySelector('[data-card-num]'));
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}

/** Відкрити блок. from — звідки (для аналітики), boardUrl — куди вести по код квитка, коли його ще нема. */
export function openCard({ from = 'site', board } = {}) {
  if (!dlg) build();
  const t = myTicket.get();
  const step = dlg.querySelector('[data-card-step3]');
  step.innerHTML = t?.code
    ? `У${NB}коментарі до${NB}переказу встав код квитка <span class="card-code"><b translate="no">${t.code}</b><button class="btn btn--secondary btn--sm" type="button" data-card-code-copy>${icons.ticket}Скопіювати код</button></span>`
    : `Хочеш нік у${NB}грі? У${NB}коментарі встав код квитка. ${board ? `<button class="card-link" type="button" data-card-board>Отримати код</button>` : `<a class="card-link" href="/#banka">Отримати код на${NB}сайті</a>`}`;
  step.querySelector('[data-card-board]')?.addEventListener('click', () => { dlg.close(); board(); });
  dlg.querySelector('[data-card-toast]').removeAttribute('data-on');
  if (!dlg.open) dlg.showModal();
  track('jar_open', { from });
  return dlg;
}
