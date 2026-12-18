// Розумна установка PWA: Android/Desktop (1-клік native prompt), iOS Safari та вбудовані браузери (Instagram/Threads/TikTok) + наскрізна аналітика.
import { track } from './analytics.js';
import { icons } from './icons.js';

const DISMISS_KEY = 'zk:pwa-dismiss';
const INSTALLED_KEY = 'zk:pwa-installed';
const OPEN_SENT_KEY = 'zk:pwa-open-sent';
const DISMISS_TTL = 7 * 86400e3;

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* приватний режим */ } };
const ssGet = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ssSet = (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* приватний режим */ } };

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let swRegistered = false;
function registerSw() {
  if (swRegistered || !('serviceWorker' in navigator)) return;
  swRegistered = true;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

let deferredPrompt = null;
let lastClickWhere = '';
let helpDlg = null;

function detectMode() {
  if (isStandalone() || lsGet(INSTALLED_KEY) === '1') return 'installed';
  if (deferredPrompt) return 'native';
  const ua = navigator.userAgent || '';
  if (/Instagram|Barcelona|Threads|musical_ly|BytedanceWebview|TikTok|trill|Telegram/i.test(ua)) return 'webview';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIos && !/CriOS|FxiOS|EdgiOS/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android_manual';
  return 'none';
}

function openHelpDialog(mode) {
  if (!helpDlg) {
    helpDlg = document.createElement('dialog');
    helpDlg.className = 'sheet pwa-sheet';
    helpDlg.setAttribute('aria-labelledby', 'pwa-sheet-title');
    document.body.append(helpDlg);
    helpDlg.addEventListener('click', (e) => {
      if (e.target === helpDlg || e.target.closest('[data-pwa-close]')) helpDlg.close();
    });
  }
  const isWv = mode === 'webview';
  const isAndroid = mode === 'android_manual';
  const title = isWv ? 'Відкрий у браузері' : isAndroid ? 'Додай на екран Android' : 'Додай на екран iPhone';
  const lead = isWv
    ? 'Instagram / TikTok не дозволяють встановлювати додатки всередині себе. Це займає 5 секунд:'
    : 'Додаток відкриватиметься на весь екран як звичайна гра з App Store:';
  const steps = isWv
    ? [
        'Натисни <b>•••</b> у правому верхньому чи нижньому кутку екрана',
        'Обери <b>«Відкрити в браузері»</b> (Chrome або Safari) — там кнопка «Встановити» спрацює в 1 клік',
      ]
    : isAndroid
      ? [
          'Натисни <b>⋮</b> у правому верхньому кутку браузера',
          'Обери <b>«Додати на головний екран»</b> або <b>«Встановити додаток»</b> → <b>«Додати»</b>',
        ]
      : [
          'Натисни кнопку <b>«Поділитися»</b> (квадрат зі стрілкою вгору) знизу екрана Safari',
          'Прогорни трохи вниз і натисни <b>«На екран «Домів»»</b> → <b>«Додати»</b>',
        ];
  helpDlg.innerHTML = `<div class="sheet__inner">
    <div class="sheet__head">
      <p class="h3" id="pwa-sheet-title">${title}</p>
      <button class="icon-btn" type="button" data-pwa-close aria-label="Закрити">${icons.close || '✕'}</button>
    </div>
    <p class="pwa-sheet__lead">${lead}</p>
    <ol class="card-steps pwa-sheet__steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
    <button class="btn btn--primary btn--block" type="button" data-pwa-close>Зрозуміло</button>
  </div>`;
  if (!helpDlg.open) helpDlg.showModal();
}

export function initPwa({ page = 'home', slotBtn = null, slotBtns = [] } = {}) {
  registerSw();

  if (isStandalone()) {
    lsSet(INSTALLED_KEY, '1');
    if (!ssGet(OPEN_SENT_KEY)) {
      ssSet(OPEN_SENT_KEY, '1');
      track('pwa_open', { p: page });
    }
    return { onGameEnd() {} };
  }

  const buttons = [
    ...(slotBtn ? [{ el: slotBtn, where: 'game_end', alwaysVisible: false }] : []),
    ...slotBtns.filter((b) => b?.el),
  ];

  let bar = null;
  let promptTrackedHome = false;
  const promptTracked = new Set();

  const isDismissed = () => {
    const ts = Number(lsGet(DISMISS_KEY) || 0);
    return ts > 0 && Date.now() - ts < DISMISS_TTL;
  };

  async function triggerInstall(where) {
    const mode = detectMode();
    if (mode === 'installed' || mode === 'none') return;
    lastClickWhere = where;
    track('pwa_click', { where, mode });
    if (mode === 'native' && deferredPrompt) {
      const ev = deferredPrompt;
      deferredPrompt = null;
      try {
        await ev.prompt();
        const ch = await ev.userChoice;
        if (ch?.outcome === 'accepted') {
          lsSet(INSTALLED_KEY, '1');
          track('pwa_install', { where });
          hideAll();
          return;
        }
      } catch { /* скасовано */ }
      syncUi();
      return;
    }
    openHelpDialog(mode);
  }

  function hideAll() {
    if (bar) bar.hidden = true;
    for (const b of buttons) b.el.hidden = true;
  }

  function ensureHomeBar() {
    if (bar || page !== 'home') return;
    bar = document.createElement('aside');
    bar.className = 'pwa-bar';
    bar.hidden = true;
    bar.setAttribute('aria-label', 'Встановити додаток');
    bar.innerHTML = `<img src="/mark.svg" width="32" height="32" alt="">
      <div class="pwa-bar__txt"><b>Залізний хлопець</b><span>Гра й табло прямо з екрана</span></div>
      <button class="btn btn--primary btn--sm pwa-bar__go" type="button" data-pwa-go>Встановити</button>
      <button class="pwa-bar__x" type="button" data-pwa-dismiss aria-label="Приховати">✕</button>`;
    document.body.append(bar);
    bar.querySelector('[data-pwa-go]').addEventListener('click', () => triggerInstall('home_bar'));
    bar.querySelector('[data-pwa-dismiss]').addEventListener('click', () => {
      lsSet(DISMISS_KEY, String(Date.now()));
      bar.hidden = true;
    });
  }

  function trackPromptOnce(where, mode) {
    if (promptTracked.has(where)) return;
    promptTracked.add(where);
    track('pwa_prompt', { where, mode });
  }

  function syncUi() {
    const mode = detectMode();
    if (mode === 'installed' || mode === 'none') {
      hideAll();
      return;
    }
    if (page === 'home' && !isDismissed()) {
      ensureHomeBar();
      const show = scrollY > 520;
      bar.hidden = !show;
      if (show && !promptTrackedHome) {
        promptTrackedHome = true;
        track('pwa_prompt', { where: 'home_bar', mode });
      }
    }
    for (const b of buttons) {
      if (b.alwaysVisible) b.el.hidden = false;
      if (!b.el.hidden) trackPromptOnce(b.where, mode);
    }
  }

  for (const b of buttons) {
    b.el.addEventListener('click', () => triggerInstall(b.where));
  }

  if (page === 'home') {
    let scT = 0;
    addEventListener('scroll', () => {
      if (scT) return;
      scT = requestAnimationFrame(() => { scT = 0; syncUi(); });
    }, { passive: true });
  }

  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    syncUi();
  });

  addEventListener('appinstalled', () => {
    lsSet(INSTALLED_KEY, '1');
    deferredPrompt = null;
    track('pwa_install', { where: lastClickWhere || 'browser' });
    hideAll();
  });

  syncUi();

  return {
    onGameEnd() {
      const mode = detectMode();
      const ok = mode !== 'installed' && mode !== 'none';
      for (const b of buttons) {
        if (b.alwaysVisible) continue;
        b.el.hidden = !ok;
        if (ok) trackPromptOnce(b.where, mode);
      }
    },
  };
}
