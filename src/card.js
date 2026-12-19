// «Підтримати Кирила» — один блок для сайту й гри: авто-ідентифікація за ніком у 1 крок + оплата через PAY.url
// або резервний переказ за номером картки банки «На нове життя». Код ЗХ-xxxx створюється автоматично й сам підставляється в Donatello.
// Відкривається будь-якою кнопкою з data-card-open="<звідки>" (модуль вантажиться ліниво) або openCard().
import { CARD, TIERS, PAY, JAR, myTicket, createTicket } from './donate.js';
import { track } from './analytics.js';
import { icons } from './icons.js';

const NB = '\u00A0';
const fmtSum = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
const groups = CARD.replace(/\D/g, '').match(/.{1,4}/g).join(' ');
const PRESETS = [
  { sum: 50, note: 'іменний квиток' },
  { sum: TIERS.wagon, note: 'нік у 3D-грі', hot: true },
  { sum: TIERS.gold, note: 'золотий вагон' },
  { sum: TIERS.vip, note: 'VIP-скін у грі' },
  { sum: TIERS.legend, note: 'супер-скін «Прайм» + іменний «Тарпан»', vip: true },
];
let dlg = null;
let selectedSum = TIERS.honor;
let nickDebounce = 0;
let issuingFor = '';

function readLocalNick() {
  try {
    return JSON.parse(localStorage.getItem('zk:nick')) || JSON.parse(localStorage.getItem('zk:forecast'))?.nick || '';
  } catch {
    return '';
  }
}

function perkPreview(sum) {
  const row = (ico, text) => `<span class="card-perk__ico">${ico}</span><span>${text}</span>`;
  if (!sum) return row(icons.ticket, `Обери суму або впиши свою · від${NB}${TIERS.wagon}${NB}₴ нік у${NB}грі, від${NB}${fmtSum(TIERS.legend)}${NB}₴ супер-скін «Прайм»`);
  if (sum >= TIERS.legend) return row(icons.crown, 'Головний спонсор: супер-скін «Прайм» + іменний «Тарпан» + VIP у списку + Stories Кирила');
  if (sum >= TIERS.vip) return row(icons.star, 'VIP-машиніст: ексклюзивний скін «VIP Золото» в Депо + золота розтяжка у 3D-грі');
  if (sum >= TIERS.gold) return row(icons.sparkles, 'Золотий вагон: золота розтяжка над коліями + золота картка-квиток для Stories');
  if (sum >= TIERS.wagon) return row(icons.train, 'Вагон підтримки: твій нік на розтяжках над коліями у 3D-грі');
  if (sum >= TIERS.honor) return row(icons.ticket, 'Почесний пасажир: іменний квиток + значок біля ніку в рекордах');
  return row(icons.heart, `Додає кілометри у маршрут! Від${NB}${TIERS.honor}${NB}₴: іменний квиток`);
}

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

function currentNickValue() {
  const inp = dlg?.querySelector('[data-card-nick]');
  return (inp ? inp.value : readLocalNick()).trim().replace(/\s+/g, ' ');
}

function buildPayUrl(sum, ticket, liveNick) {
  if (!PAY.url) return '';
  try {
    const u = new URL(PAY.url);
    if (PAY.provider === 'donatello') {
      if (sum > 0) u.searchParams.set('a', String(sum));
      const n = (liveNick || ticket?.nick || '').trim();
      if (n) u.searchParams.set('c', n);
      if (ticket?.code && (!n || ticket.nick.toLowerCase() === n.toLowerCase())) {
        u.searchParams.set('m', ticket.code);
      }
    }
    return u.toString();
  } catch { return PAY.url; }
}

function buildMonoUrl(sum, ticket, liveNick) {
  if (!JAR?.url) return '';
  try {
    const u = new URL(JAR.url);
    if (sum > 0) u.searchParams.set('a', String(sum));
    const n = (liveNick || '').trim();
    if (ticket?.code && (!n || ticket.nick?.toLowerCase() === n.toLowerCase())) {
      u.searchParams.set('t', ticket.code);
    } else if (n) {
      u.searchParams.set('t', n);
    }
    return u.toString();
  } catch { return JAR.url; }
}

function renderPresets() {
  return `<div class="card-sums" role="group" aria-label="Скільки переказати">${PRESETS.map((p) => {
    const body = p.vip
      ? `<span class="card-sums__vip-txt"><b>${fmtSum(p.sum)}${NB}₴</b><span>${p.note}</span></span><span class="card-sums__vip-ico" aria-hidden="true">${icons.crown}</span>`
      : `<b>${fmtSum(p.sum)}${NB}₴</b><span>${p.note}</span>`;
    return `
    <button class="card-sum${p.hot ? ' card-sums__hot' : ''}${p.vip ? ' card-sums__vip' : ''}" type="button" data-sum="${p.sum}" aria-pressed="${p.sum === selectedSum}">${body}</button>`;
  }).join('')}</div>
    <label class="card-custom" data-sum-custom-wrap>
      <span class="card-custom__label">Своя сума</span>
      <input class="card-custom__input" type="number" inputmode="numeric" min="10" max="100000" step="10" placeholder="напр. 350" autocomplete="off" data-sum-custom>
      <span class="card-custom__cur" aria-hidden="true">₴</span>
    </label>
    <p class="card-perk" data-card-perk>${perkPreview(selectedSum)}</p>`;
}

function setIdStatus(text, tone = '') {
  const el = dlg?.querySelector('[data-card-id-status]');
  if (!el) return;
  el.textContent = text;
  if (tone) el.dataset.tone = tone;
  else el.removeAttribute('data-tone');
}

async function ensureTicketForNick(rawNick) {
  const clean = rawNick.trim().replace(/\s+/g, ' ');
  if (!clean) {
    setIdStatus('Можна без ніку (анонімно), але з ніком отримаєш плюшки!');
    syncDirectLink();
    return null;
  }
  const existing = myTicket.get();
  if (existing?.code && existing.nick?.toLowerCase() === clean.toLowerCase()) {
    setIdStatus(`✓ Код ${existing.code} підставиться автоматично`, 'ok');
    syncDirectLink();
    return existing;
  }
  if (issuingFor === clean) return existing;
  issuingFor = clean;
  setIdStatus(`Готуємо ідентифікатор для «${clean}»…`);
  try {
    const t = await createTicket(clean);
    if (currentNickValue().toLowerCase() !== clean.toLowerCase()) return null;
    const prev = myTicket.get();
    const saved = {
      code: t.code,
      nick: t.nick,
      status: prev?.code === t.code ? prev.status : 'waiting',
      tier: prev?.code === t.code ? prev.tier : undefined,
      at: new Date().toISOString(),
    };
    myTicket.set(saved);
    window.dispatchEvent(new CustomEvent('zk:ticket-updated'));
    try { localStorage.setItem('zk:nick', JSON.stringify(t.nick)); } catch { /* приватний режим */ }
    setIdStatus(`✓ Код ${t.code} підставиться автоматично`, 'ok');
    renderTicketBar();
    syncDirectLink();
    return saved;
  } catch (e) {
    const msg = {
      nick_rejected: 'Цей нік не підійде, спробуй інший',
      nick_chars: 'У ніку є недозволені символи',
      nick_too_long: 'Нік до 20 символів',
      rate_limited: 'Можна донатити: нік все одно підхопиться автоматично',
    }[e?.code] || 'Нік підхопиться автоматично';
    setIdStatus(msg, e?.code === 'nick_rejected' || e?.code === 'nick_chars' || e?.code === 'nick_too_long' ? 'err' : '');
    syncDirectLink();
    return null;
  } finally {
    if (issuingFor === clean) issuingFor = '';
  }
}

function renderTicketBar() {
  const step = dlg?.querySelector('[data-card-step3]');
  if (!step) return;
  const t = myTicket.get();
  if (!t?.code) {
    step.hidden = true;
    step.innerHTML = '';
    return;
  }
  step.hidden = false;
  step.innerHTML = `<p class="card-ticket-bar__text">Авто-код для прив’язки донату (уже вшитий у кнопку):</p>
    <span class="card-code"><b translate="no">${t.code}</b><button class="btn btn--secondary btn--sm" type="button" data-card-code-copy>${icons.ticket}Скопіювати</button></span>`;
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
  const monoBtn = JAR?.url ? `<a class="btn btn--block card-direct__mono" href="${JAR.url}" target="_blank" rel="noopener" data-pay-mono>
      <span class="mono-lockup" translate="no">
        <span class="mono-word">mono</span>
        <span class="mono-pay-pill">Pay</span>
      </span>
      <span class="mono-sep" aria-hidden="true"></span>
      <span class="mono-sum" data-mono-label>${fmtSum(selectedSum)}${NB}₴</span>
    </a>` : '';
  const directBox = hasDirect ? `<div class="card-direct">
      <a class="btn btn--primary btn--block card-direct__btn" href="${PAY.url}" target="_blank" rel="noopener" data-pay-direct>
        ${icons.heart}<span data-pay-label>Підтримати · ${fmtSum(selectedSum)}${NB}₴</span>
      </a>
      ${monoBtn}
      <p class="sheet__hint card-direct__sub">Apple Pay · Google Pay · monobank · крипто</p>
    </div>` : '';

  dlg.innerHTML = `<div class="sheet__inner" tabindex="-1">
    <div class="sheet__head">
      <p class="h3" id="card-title">Підтримати Кирила</p>
      <button class="icon-btn" type="button" data-card-close aria-label="Закрити">${icons.close}</button>
    </div>
    <p class="card-sheet__lead">Дякую за${NB}підтримку! Кожна гривня штовхає «Тарпан» і${NB}відкриває плюшки в${NB}грі.</p>
    ${renderPresets()}
    <div class="card-nick">
      <label class="card-custom" data-card-nick-wrap>
        <span class="card-custom__label">Твій нік</span>
        <input class="card-nick__input" type="text" maxlength="20" placeholder="у 3D-гру (необов’язково)" autocomplete="nickname" spellcheck="false" data-card-nick>
      </label>
      <p class="card-id-status" data-card-id-status role="status" aria-live="polite"></p>
    </div>
    ${directBox}
    ${hasDirect ? '' : cardBox}
    <div class="card-ticket-bar" data-card-step3 hidden></div>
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
        toast(`Мінімальна сума: 10${NB}₴`);
        dlg.querySelector('[data-sum-custom]')?.focus();
        return;
      }
      track('cta_click', { id: 'pay_direct', sum: selectedSum });
      const code = myTicket.get()?.code;
      if (code) copyText(code); // про запас у буфер
      return;
    }
    if (e.target.closest('[data-pay-mono]')) {
      if (selectedSum > 0 && selectedSum < 10) {
        e.preventDefault();
        toast(`Мінімальна сума: 10${NB}₴`);
        dlg.querySelector('[data-sum-custom]')?.focus();
        return;
      }
      track('cta_click', { id: 'pay_mono', sum: selectedSum });
      const code = myTicket.get()?.code;
      if (code) copyText(code); // про запас у буфер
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

  const nickInput = dlg.querySelector('[data-card-nick]');
  nickInput?.addEventListener('input', () => {
    clearTimeout(nickDebounce);
    const v = currentNickValue();
    syncDirectLink();
    if (!v) {
      setIdStatus('Можна без ніку (анонімно), але з ніком отримаєш плюшки!');
      return;
    }
    nickDebounce = setTimeout(() => { ensureTicketForNick(v); }, 450);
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
  const perk = dlg?.querySelector('[data-card-perk]');
  if (perk) perk.innerHTML = perkPreview(selectedSum);
  if (!a) return;
  a.href = buildPayUrl(selectedSum, myTicket.get(), currentNickValue());
  const lbl = dlg.querySelector('[data-pay-label]');
  if (lbl) lbl.textContent = selectedSum > 0 ? `Підтримати · ${fmtSum(selectedSum)}${NB}₴` : 'Підтримати вільною сумою';
  const mono = dlg.querySelector('[data-pay-mono]');
  if (mono) {
    mono.href = buildMonoUrl(selectedSum, myTicket.get(), currentNickValue());
    const monoLbl = dlg.querySelector('[data-mono-label]');
    if (monoLbl) monoLbl.textContent = selectedSum > 0 ? `${fmtSum(selectedSum)}${NB}₴` : 'вільна сума';
  }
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

/** Відкрити блок. from — звідки (для аналітики). */
export function openCard({ from = 'site' } = {}) {
  if (!dlg) build();
  const t = myTicket.get();
  const initialNick = t?.nick || readLocalNick() || '';
  const nickInput = dlg.querySelector('[data-card-nick]');
  if (nickInput && !nickInput.value) nickInput.value = initialNick;
  renderTicketBar();
  syncDirectLink();
  if (initialNick) {
    if (t?.code && t.nick?.toLowerCase() === initialNick.toLowerCase()) {
      setIdStatus(`✓ Код ${t.code} підставиться автоматично`, 'ok');
    } else {
      ensureTicketForNick(initialNick);
    }
  } else {
    setIdStatus('Впиши нік, щоб потрапити у 3D-гру і список (можна й анонімно)');
  }
  dlg.querySelector('[data-card-toast]').removeAttribute('data-on');
  if (!dlg.open) {
    dlg.showModal();
    dlg.querySelector('.sheet__inner')?.focus({ preventScroll: true });
  }
  track('jar_open', { from });
  return dlg;
}
