// «Підтримати Кирила» — один блок для сайту й гри: пряма оплата в 2 кліки (Apple Pay / Google Pay через PAY.url)
// або резервний переказ за номером картки банки «На нове життя». Нік прив'язується за кодом квитка в коментарі.
// Відкривається будь-якою кнопкою з data-card-open="<звідки>" (модуль вантажиться ліниво) або openCard().
import { CARD, TIERS, PAY, myTicket } from './donate.js';
import { track } from './analytics.js';
import { icons } from './icons.js';

const NB = '\u00A0';
const fmtSum = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
const groups = CARD.replace(/\D/g, '').match(/.{1,4}/g).join(' ');
const PRESETS = [
  { sum: 50, note: 'іменний квиток' },
  { sum: TIERS.wagon, note: 'твій нік у грі', hot: true },
  { sum: 500, note: '«Тарпан» швидше' },
  { sum: 1000, note: 'турбо-рейс' },
  { sum: 2000, note: 'максимальний буст', vip: true },
];
let dlg = null;
let selectedSum = TIERS.wagon;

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

function buildPayUrl(sum, ticket) {
  if (!PAY.url) return '';
  try {
    const u = new URL(PAY.url);
    if (PAY.provider === 'donatello') {
      if (sum) u.searchParams.set('a', String(sum));
      if (ticket?.nick) u.searchParams.set('c', ticket.nick);
      if (ticket?.code) u.searchParams.set('m', ticket.code);
    }
    return u.toString();
  } catch { return PAY.url; }
}

function renderPresets() {
  return `<div class="card-sums" role="group" aria-label="Скільки переказати">${PRESETS.map((p) => `
    <button class="card-sum${p.hot ? ' card-sums__hot' : ''}${p.vip ? ' card-sums__vip' : ''}" type="button" data-sum="${p.sum}" aria-pressed="${p.sum === selectedSum}">
      <b>${fmtSum(p.sum)}${NB}₴</b><span>${p.note}</span>
    </button>`).join('')}</div>
    <label class="card-custom" data-sum-custom-wrap>
      <span class="card-custom__label">Своя сума</span>
      <input class="card-custom__input" type="number" inputmode="numeric" min="10" max="100000" step="10" placeholder="напр. 350" autocomplete="off" data-sum-custom>
      <span class="card-custom__cur" aria-hidden="true">₴</span>
    </label>`;
}

function build() {
  const hasDirect = !!PAY.url;
  dlg = document.createElement('dialog');
  dlg.className = 'sheet card-sheet';
  dlg.setAttribute('aria-labelledby', 'card-title');
  const cardBox = `<div class="card-num">
      <span class="label">Картка банки</span>
      <p class="card-num__digits" data-card-num translate="no">${groups.replace(/ /g, '<i> </i>')}</p>
      <button class="btn ${hasDirect ? 'btn--secondary' : 'btn--primary'} btn--block" type="button" data-card-copy>${icons.ticket}<span data-card-copy-text>Скопіювати номер</span></button>
    </div>`;
  const directBox = hasDirect ? `<div class="card-direct">
      <a class="btn btn--primary btn--block card-direct__btn" href="${PAY.url}" target="_blank" rel="noopener" data-pay-direct>
        ${icons.heart}<span data-pay-label>Підтримати · ${fmtSum(selectedSum)}${NB}₴</span>
      </a>
      <p class="sheet__hint card-direct__sub">Картка · Apple Pay · Google Pay · крипто</p>
    </div>` : '';

  dlg.innerHTML = `<div class="sheet__inner">
    <div class="sheet__head">
      <p class="h3" id="card-title">Підтримати Кирила</p>
      <button class="icon-btn" type="button" data-card-close aria-label="Закрити">${icons.close}</button>
    </div>
    <p class="card-sheet__lead">Дякую за${NB}підтримку! Кожна гривня штовхає «Тарпан» і${NB}відкриває нове в${NB}грі для${NB}всіх.</p>
    ${renderPresets()}
    ${directBox}
    ${hasDirect ? '' : cardBox}
    <div class="card-ticket-bar" data-card-step3></div>
    <p class="card-toast" data-card-toast role="status" aria-live="polite"></p>
  </div>`;
  document.body.append(dlg);
  dlg.querySelector('[data-card-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) { dlg.close(); return; }
    const sumBtn = e.target.closest('[data-sum]');
    if (sumBtn) { selectSum(Number(sumBtn.dataset.sum)); return; }
    if (e.target.closest('[data-pay-direct]')) {
      if (selectedSum > 0 && selectedSum < 10) {
        e.preventDefault();
        toast(`Мінімальна сума — 10${NB}₴`);
        dlg.querySelector('[data-sum-custom]')?.focus();
        return;
      }
      track('cta_click', { id: 'pay_direct', sum: selectedSum });
      const code = myTicket.get()?.code;
      if (code) copyText(code); // про запас у буфер, якщо сервіс не підставив коментар
      return;
    }
    if (e.target.closest('[data-card-copy]')) copyCard();
    if (e.target.closest('[data-card-code-copy]')) copyCode();
  });
  const customInput = dlg.querySelector('[data-sum-custom]');
  const customWrap = dlg.querySelector('[data-sum-custom-wrap]');
  customInput?.addEventListener('input', () => {
    const raw = customInput.value.replace(/\D/g, '');
    if (!raw) {
      selectedSum = 0;
      dlg.querySelectorAll('[data-sum]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      customWrap?.removeAttribute('data-active');
      syncDirectLink();
      return;
    }
    const clamped = Math.min(100000, Math.max(1, Number(raw)));
    if (String(clamped) !== customInput.value) customInput.value = String(clamped);
    selectedSum = clamped;
    dlg.querySelectorAll('[data-sum]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    customWrap?.setAttribute('data-active', '');
    syncDirectLink();
  });
}

function selectSum(sum) {
  selectedSum = sum;
  dlg.querySelectorAll('[data-sum]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.sum) === sum));
  const customInput = dlg.querySelector('[data-sum-custom]');
  if (customInput) customInput.value = '';
  dlg.querySelector('[data-sum-custom-wrap]')?.removeAttribute('data-active');
  syncDirectLink();
}

function syncDirectLink() {
  const a = dlg?.querySelector('[data-pay-direct]');
  if (!a) return;
  a.href = buildPayUrl(selectedSum, myTicket.get());
  const lbl = dlg.querySelector('[data-pay-label]');
  if (lbl) lbl.textContent = selectedSum > 0 ? `Підтримати · ${fmtSum(selectedSum)}${NB}₴` : 'Підтримати вільною сумою';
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

/** Відкрити блок. from — звідки (для аналітики), board — функція відкриття посадки по код квитка. */
export function openCard({ from = 'site', board } = {}) {
  if (!dlg) build();
  const t = myTicket.get();
  const step = dlg.querySelector('[data-card-step3]');
  step.innerHTML = t?.code
    ? `<p class="card-ticket-bar__text">Встав код у${NB}повідомлення до${NB}донату:</p><span class="card-code"><b translate="no">${t.code}</b><button class="btn btn--secondary btn--sm" type="button" data-card-code-copy>${icons.ticket}Скопіювати</button></span>`
    : `<p class="card-ticket-bar__text">Від${NB}${TIERS.honor}${NB}₴ — іменний квиток, від${NB}${TIERS.wagon}${NB}₴ — твій нік у${NB}грі. ${board ? `<button class="card-link" type="button" data-card-board>Отримати код</button>` : `<a class="card-link" href="/#banka">Отримати код</a>`}</p>`;
  step.querySelector('[data-card-board]')?.addEventListener('click', () => { dlg.close(); board(); });
  syncDirectLink();
  dlg.querySelector('[data-card-toast]').removeAttribute('data-on');
  if (!dlg.open) dlg.showModal();
  track('jar_open', { from });
  return dlg;
}
