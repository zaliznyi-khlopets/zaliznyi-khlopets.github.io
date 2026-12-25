// Гра «Залізний хлопець»: екрани, HUD, завантаження, рекорди, досягнення, карточка для сторіс. Тяжёлое (three.js, модели) грузится лениво за экраном прибытия поезда.
import { initAutoUpdate } from '../version.js';
import { setFlaps, fmtKg } from '../flap.js';
import { icons } from '../icons.js';
import { track, trackPageOpen } from '../analytics.js';
import { initPwa } from '../pwa.js';
import { sfx } from './audio.js';
import { daySeed, dayLeader, submitRecord, flushQueue, nick, bestToday, saveBest, NICK_ERRORS } from './net.js';
import { localSeed } from './rng.js';
import { hooks } from './hooks.js';
import { ROUTE as STATIONS, FINISH_AT as FINISH } from './route.js';
import { MAX_RUN_KG } from './patterns.js';
import { checkRun, dailyTasks, addToDaily } from './achievements.js';
import { SKINS, BRANCHES, PERK_MAP, computeBuildSynergies, loadDepot, isSkinUnlocked, setEquippedSkin, setDonorTier, saveDepotRun } from './perks.js';
import { renderCard, shareCard, shareLink, challengeUrl, readChallenge } from './share.js';
import { getRoute, tierAtLeast, getMyDonorTier, myTicket, EVENT_GOAL_KG } from '../donate.js';
import { api } from '../data.js';
import { prewarm } from './prewarm.js';
import { installCutscene } from './cutscene.js';
import { WINTER } from '../season.js';
import { buildLadder, evalChase, overtakeMessage, endChaseSummary } from './chase.js';
import {
  ROOKIE_RUNS, resolveRookieEnabled, getBossGuide, shouldShowBossGuide,
  readRookiePref, writeRookiePref, readSeenBosses, markBossSeen,
} from './rookie.js';
import {
  readStreak, touchStreak, grantShareBonus, hasShareBonusToday,
  consumeShareBonus, allDailyDone, rankBadgeText,
} from './retention.js';
import { makeGhostGate } from './ghost.js';

// Маршрут до фіналу: сума банки й пасажири — паралельно з моделями; без мережі гра йде як є.
const routeP = getRoute().catch(() => null);
const boardP = api.getBoard().catch(() => null);
const eventP = api.getEvent().catch(() => null);
const MISSIONS = [
  'Скинь 15+ кг у «Рейсі дня»',
  'Зроби 3 увороти «Ледь не зачепив!»',
  'Дістанься «Нового життя» і вийди в Експрес',
  'Пробіжи без жодного бургера до Києва',
];

const $ = (id) => document.getElementById(id);
const nextTask = () => new Promise((r) => setTimeout(r, 0));
const q = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(pointer: coarse)').matches;
const body = document.body;
const nf = new Intl.NumberFormat('uk-UA');

document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icons[el.dataset.icon] || ''; });

// ---------------------------------------------------------------- экраны
let openScreen = null;
function show(id) {
  for (const s of document.querySelectorAll('.screen:not(.screen--loader)')) {
    const on = s.id === id;
    s.hidden = !on;
    if (on) { s.removeAttribute('data-in'); void s.offsetWidth; s.setAttribute('data-in', ''); }
  }
  openScreen = id;
  body.dataset.state = id || 'run';
  const focus = id && $(id).querySelector('[data-autofocus], .btn--primary');
  if (focus && !touch) setTimeout(() => focus.focus({ preventScroll: true }), 60);
}

// ---------------------------------------------------------------- банка: той самий блок, що на сайті, поверх гри
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-card-open]');
  if (!b) return;
  import('../card.js').then((m) => m.openCard({ from: b.dataset.cardOpen }));
});

// ---------------------------------------------------------------- звук
function paintSound() {
  const on = sfx.enabled;
  for (const b of document.querySelectorAll('[data-sound]')) {
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', on ? 'Вимкнути звук' : 'Увімкнути звук');
    const ico = b.querySelector('.ico'); if (ico) ico.outerHTML = icons[on ? 'soundOn' : 'soundOff'];
    const l = b.querySelector('[data-sound-label]'); if (l) l.textContent = on ? 'Звук: увімк' : 'Звук: вимк';
  }
}
document.querySelectorAll('[data-sound]').forEach((b) => b.addEventListener('click', () => { sfx.set(!sfx.enabled); paintSound(); if (sfx.enabled) sfx.good(); }));
try { if (localStorage.getItem('zk:sound') === '1') sfx.set(true); } catch { /* приватный режим */ }
paintSound();

// ---------------------------------------------------------------- офлайн
const offlineEl = $('offline');
const paintOnline = () => { offlineEl.hidden = navigator.onLine; };
addEventListener('online', () => { paintOnline(); flushQueue(); });
addEventListener('offline', paintOnline);
paintOnline();
flushQueue();
trackPageOpen('game');
const pwa = initPwa({
  page: 'game',
  slotBtns: [
    { el: $('installStartBtn'), where: 'game_start', alwaysVisible: true },
    { el: $('installAppBtn'), where: 'game_end', alwaysVisible: false },
  ],
});

// ---------------------------------------------------------------- нет WebGL
// Отдельный пробный контекст не создаём (на SwiftShader это ~0,4 с главного потока): нет WebGL — Runner.create бросит, см. start()
function noGl() {
  $('loader').hidden = true; show('nogl');
  const st = document.querySelector('[data-word="status"]');
  const words = ['ЗАТРИМКА', 'НЕ ЇДЕ', 'ЧЕКАЄМО'];
  let i = 0; setFlaps(st, words[0], { animate: false });
  if (!reduced) setInterval(() => { if (!document.hidden) setFlaps(st, words[++i % words.length]); }, 3200);
  track('game_nogl');
}
if (q.get('nogl') === '1' || !window.WebGLRenderingContext) noGl(); else boot();

// ---------------------------------------------------------------- загрузка
async function boot() {
  const bytes = { kirill: [0, 951e3], park: [0, 527e3], items: [0, 35e3] };
  let js = 0;
  const paint = () => {
    const b = Object.values(bytes);
    const p = Math.min(1, 0.2 * js + 0.8 * (b.reduce((s, [l]) => s + l, 0) / b.reduce((s, [, t]) => s + t, 0)));
    $('loadBar').style.setProperty('--p', p.toFixed(3));
    $('loadPct').textContent = `${Math.round(p * 100)} %`;
    if (!reduced) {
      const off = (1 - p).toFixed(3);
      $('loader').style.setProperty('--off', off);
      $('arriveTrain').style.setProperty('--off', off);
      $('arriveBeam').style.setProperty('--off', off);
    }
  };
  if (reduced) {
    $('loader').style.setProperty('--off', 0);
    $('arriveTrain').style.setProperty('--off', 0);
    $('arriveBeam').style.setProperty('--off', 0);
  }
  const track = (k) => (e) => { bytes[k] = [e.loaded, e.lengthComputable && e.total ? e.total : Math.max(bytes[k][1], e.loaded)]; paint(); };
  paint();
  const seedP = Promise.race([daySeed(), new Promise((r) => setTimeout(() => r({ seed: localSeed(), online: false }), 3000))]);
  let mods, assets;
  try {
    mods = await Promise.all([import('./runner.js'), import('./kit.js'), import('./hero.js'), import('./input.js')]);
    js = 1; paint();
    const [runnerMod, kit, hero] = mods;
    // земля й щебінь для світу — шматками, поки мережа везе моделі (потік тут здебільшого чекає)
    runnerMod.bakeTextures(nextTask).catch((e) => console.warn('bakeTextures', e));
    assets = await Promise.all([
      kit.loadKit('/models/trains/park.glb', { onProgress: track('park') }),
      kit.loadKit('/models/items.glb', { onProgress: track('items') }),
      hero.loadHeroes('/models/kirill.glb', track('kirill')),
    ]);
  } catch (e) {
    console.error(e);
    $('loadText').textContent = navigator.onLine ? 'Потяг затримується' : 'Немає зв’язку';
    $('loadPct').textContent = '';
    const b = document.createElement('button'); b.className = 'btn btn--primary btn--block'; b.type = 'button';
    b.innerHTML = `Спробувати ще ${icons.retry}`; b.onclick = () => location.reload();
    document.querySelector('.loader__text').append(b);
    return;
  }
  const [{ Runner, fmtDelta }, , , { bindInput }] = mods;
  const [park, items, heroes] = assets;
  const { seed } = await seedP;
  start({ Runner, fmtDelta, bindInput, park, items, heroes, seed });
}

// ---------------------------------------------------------------- гра
// 8 фраз Кирила: бульбашки над ним; якщо з'явиться запис голосу — /audio/kirill/<id>.mp3 (список у manifest.json)
const SAY = {
  start: 'Тренере, не наздоженеш!', junk: 'Один бургер не рахується… правда?', combo: 'Залізний режим!',
  boost: 'Мій «Тарпан»! Поїхали!', coach: 'Тільки не свисток…', stumble: 'Ой… вагон широкий',
  second: 'Друге дихання!', station: (name) => `${name}! Біжу далі`,
};
const CAUGHT = ['«Попався, любителю хот-догів!»', '«Кириле, присідання о шостій!»', '«Від мене не втечеш, я теж бігав!»', '«Ще кілометр, і я б здався. Жартую.»'];
const CRASH = ['Вагон не поступився. Вагони взагалі вперті.', 'Бах! Тренер навіть не біг, просто підійшов.', 'Не вписався в колію. Буває і з залізними.'];
const GTA_CAUGHT = ['Штраф: 50 присідань прямо на коліях', 'Нічний перекус конфісковано тренером', 'Пульс 170. Тренування починається зараз', 'Від свистка ще ніхто не тікав'];
const GTA_CRASH = ['Вагон виявився важчим за 190 кг', 'Потяг розклад не змінює', 'Колія зайнята. Дивись на семафор'];
const voice = { list: null, el: null };
fetch('/audio/kirill/manifest.json').then((r) => (r.ok ? r.json() : null)).then((l) => { voice.list = Array.isArray(l) ? l : null; }).catch(() => {});

async function start({ Runner, fmtDelta, bindInput, park, items, heroes, seed }) {
  const canvas = $('c');
  let runner;
  try { runner = await Runner.create({ canvas, park, items, heroes, reduced }, nextTask); } catch (e) { console.error(e); noGl(); return; }
  window.__zkGame = {
    runner, hooks,
    triggerBoss: (id = 1, lap = 0) => {
      if (runner.state === 'intro') { runner.state = 'run'; runner.emit('run'); }
      runner.boss.reset();
      runner.boss.start(id, lap);
    },
    stopBoss: () => {
      runner.boss.reset();
      runner.emit('boss', { active: false });
    },
    triggerBossAttack: (projDist = 6.2) => runner.boss.debugTriggerAttack(projDist),
    triggerBossGate: (goodLane = 1, distAhead = 20) => runner.boss.debugTriggerGate(goodLane, distAhead),
    triggerPerkChoice: (bossId = 1) => runner.openPerkChoice(bossId),
    openPerkChoice: (bossId = 1) => runner.openPerkChoice(bossId),
    showPause: (on = true) => {
      if (on && runner.state === 'intro') { runner.state = 'run'; runner.emit('run'); }
      runner.pause(!!on);
    },
    triggerIronMode: () => { runner.will = 100; runner.activateIronWill(); },
    setDarkStretch: (v) => { runner.forceDark = v === null ? null : !!v; },
    setSkin: (id) => runner.setSkin(id),
    spawnGift: (dist, lane) => runner.spawnGiftAhead(dist, lane),
    setTestMode: (on) => runner.setTestMode(on),
    getPlaytestStats: () => runner.getPlaytestStats(),
    triggerJetpack: (secs = 10) => runner.debugTriggerJetpack(secs),
    triggerIron: (secs = 10) => runner.debugTriggerIron(secs),
    spawnJetpackPickup: (ahead = 14) => runner.debugSpawnJetpackPickup(ahead),
    triggerBoard: (secs = 15) => runner.debugTriggerBoard(secs),
    spawnBoardPickup: (ahead = 14) => runner.debugSpawnBoardPickup(ahead),
    triggerBiome: (lap = 1, opts) => runner.debugTriggerBiome(lap, opts),
    debugTriggerBiome: (lap = 1, opts) => runner.debugTriggerBiome(lap, opts),
    triggerWind: (dir = 1, ahead = 14) => runner.debugTriggerWind(dir, ahead),
    triggerBridgeWind: (dir = 1, ahead = 14) => runner.debugTriggerWind(dir, ahead),
    triggerSpeedStrip: (ahead = 18) => runner.debugSpawnSpeedStrip(ahead),
    triggerChoiceGate: (ahead = 22) => runner.debugSpawnChoiceGate(ahead),
    spawnSpeedStrip: (ahead = 18) => runner.spawnSpeedStrip(ahead),
    spawnChoiceGate: (ahead = 22) => runner.spawnChoiceGate(ahead),
    spawnSpringPad: (ahead = 16) => runner.spawnSpringPad(ahead),
    triggerBridgeGap: () => runner.debugTriggerBridgeGap(),
    placeTrainAhead: (lane = 2, ahead = 18) => runner.debugPlaceTrainAhead(lane, ahead),
    triggerLightning: (struck = true) => runner.debugTriggerLightning(struck),
    triggerBiomePortal: (lap = 1) => runner.debugSpawnBiomePortal(lap),
    triggerRoofKing: () => runner.debugTriggerRoofKing(),
  }; // для автотестів і консолі
  const autoUpd = initAutoUpdate({
    isBusy: () => runner?.state === 'run' || runner?.state === 'pause',
    onPending: (remote) => {
      const pill = $('updatePill');
      if (!pill) return;
      pill.textContent = `Оновлення ${remote?.version ? `v${remote.version} ` : ''}готове · Оновити`;
      pill.hidden = false;
    },
  });
  $('updatePill')?.addEventListener('click', () => autoUpd.applyPending());
  runner.on('wind', (w) => {
    const el = $('windCue');
    if (!el) return;
    if (!w) { el.hidden = true; el.removeAttribute('data-dir'); return; }
    el.hidden = false;
    el.setAttribute('data-dir', w.dir > 0 ? 'r' : 'l');
    const txt = $('windCueTxt');
    if (txt) txt.textContent = w.dir > 0 ? 'ВІТЕР → · СВАЙП ВЛІВО АБО ↓' : '← ВІТЕР · СВАЙП ВПРАВО АБО ↓';
  });
  let depot = loadDepot();
  runner.setSkin(depot.skin);
  let rookiePref = readRookiePref();
  let rookieOn = resolveRookieEnabled({ runs: depot.runs, pref: rookiePref });
  let seenBosses = readSeenBosses();
  function syncRookieUi() {
    rookieOn = resolveRookieEnabled({ runs: depot.runs, pref: rookiePref });
    runner.setRookie(rookieOn);
    const btn = $('rookieToggle');
    if (!btn) return;
    btn.setAttribute('aria-pressed', rookieOn);
    if ($('rookiePill')) $('rookiePill').textContent = rookieOn ? 'УВІМК' : 'ВИМК';
    if ($('rookieTitle')) $('rookieTitle').innerHTML = rookieOn
      ? `<span class="rookie__ico" aria-hidden="true">${icons.shield}</span>Режим новачка`
      : `<span class="rookie__ico" aria-hidden="true">${icons.bolt}</span>Стандартний режим`;
    if ($('rookieSub')) {
      $('rookieSub').textContent = rookieOn
        ? (rookiePref === null && depot.runs < ROOKIE_RUNS
            ? `Забіг ${depot.runs + 1} з ${ROOKIE_RUNS} · +1 Друге дихання · спокійніший темп`
            : '+1 Друге дихання · спокійніший темп · підказки босів')
        : 'Повний темп і складність босів · можна увімкнути';
    }
  }
  $('rookieToggle')?.addEventListener('click', () => {
    rookiePref = rookieOn ? 'off' : 'on';
    writeRookiePref(rookiePref);
    sfx.lane();
    syncRookieUi();
    track('rookie_toggle', { on: rookieOn ? 1 : 0 });
  });
  syncRookieUi();
  const daySeedV = seed;
  let mode = 'day', runSeed = seed, firstRun = true, lastResult = null, lastAch = [], eventState = null;
  let dayEntries = [], dayMeKg = 0;
  let chaseLadder = [], chasePassed = 0, chaseKey = '', chaseFlashT = 0;
  let lastChaseState = null, lastRank = null;
  const rival = readChallenge();
  const renderEvBox = () => {
    const box = $('evBox');
    if (!box) return;
    if (!eventState?.ok || !eventState.active) { box.hidden = true; return; }
    const goal = Math.max(1, Number(eventState.goal_kg) || EVENT_GOAL_KG);
    const kg = Math.max(0, Math.round(Number(eventState.total_kg) || 0));
    const pct = Math.min(100, (kg / goal) * 100);
    const evTitle = WINTER ? 'Різдвяний експрес · Проти антибонусу' : 'Івент до 21.12 · Проти антибонусу';
    box.innerHTML = `<div class="evbox__top"><b>${evTitle}</b><span>−${nf.format(kg)} / ${nf.format(goal)} кг</span></div><div class="evbox__bar" aria-hidden="true"><i style="transform:scaleX(${(pct / 100).toFixed(4)})"></i></div><p class="evbox__hint">Скинь ≥ 45 кг → золотий штамп у сторіс · Топ-3 дня в Stories Кирила</p>`;
    box.hidden = false;
  };
  eventP.then((ev) => { if (ev?.ok) { eventState = ev; renderEvBox(); } }).catch(() => {});
  await nextTask(); // конструктор і reset — різні задачі, а не одна довга
  installCutscene({ runner, hooks });
  runner.reset(runSeed);
  let warm = false;
  const warmed = prewarm(runner).then((done) => (done ? runner.draw() : runner.warm())).then(() => { warm = true; });
  // AudioContext на Windows открывается до секунды — создаём на первом движении/касании, а не на загрузке
  const PREP = ['pointermove', 'pointerdown', 'keydown', 'touchstart'];
  const prep = () => { PREP.forEach((e) => removeEventListener(e, prep, true)); sfx.prepare(); };
  PREP.forEach((e) => addEventListener(e, prep, { capture: true, passive: true }));
  // Донатні скіни: синхронізуємо рівень донатера цього пристрою + іменні розтяжки / «Тарпан» спонсора
  const syncTier = (t) => {
    if (!t) return;
    depot = setDonorTier(t);
    renderDepot();
  };
  const savedT = myTicket.get()?.tier;
  if (savedT) syncTier(savedT);
  getMyDonorTier().then((r) => { if (r?.tier) syncTier(r.tier); }).catch(() => {});

  // «Вагон підтримки»: ніки від 200 ₴ на растяжках над коліями (500+ золоті, 2000+ спонсорські на «Тарпані»)
  let boards = null;
  routeP.then(async (r) => {
    const pax = r?.passengers.filter((p) => tierAtLeast(p.tier, 'wagon')) || [];
    const legends = r?.passengers.filter((p) => p.tier === 'legend').map((p) => p.nick) || [];
    if (legends.length) runner.setTarpanSponsors(legends);
    if (!pax.length) return;
    const { makeNickBoards } = await import('./nickboards.js');
    boards = await makeNickBoards(runner.scene, pax);
    window.__zkGame.boards = boards;
  }).catch((e) => console.error('nickboards', e));

  // --- HUD
  const kgEl = $('kg'), lostEl = $('lost'), weightEl = kgEl.closest('.weight');
  setFlaps(kgEl, fmtKg(190), { animate: false });
  const stops = $('routeStops');
  // підпис зсунутий на ту саму частку своєї ширини, що й зупинка на смузі: краї не злипаються на 390 px
  stops.innerHTML = STATIONS.map(({ name, at }) => { const k = (at / FINISH) * 100; return `<span style="left:${k}%;transform:translateX(-${k}%)">${name}</span>`; }).join('');
  const stopEls = [...stops.children];
  let railW = 0;
  const measure = () => { railW = $('routeTrain').parentElement.clientWidth; };
  measure();
  addEventListener('resize', () => { runner.resize(); measure(); });

  const ghostGate = makeGhostGate(runner.scene);
  window.__zkGame.triggerGhostGate = (label = 'Іван', remKg = 3.2, tag = '#2') => {
    if (runner.state === 'intro') { runner.state = 'run'; runner.emit('run'); }
    const rem = Math.max(0.1, Number(remKg) || 3.2);
    const targetKg = runner.lostKg + rem;
    ghostGate.show(runner, { id: `dbg-${tag}-${label}-${Date.now()}`, tag, label, kg: targetKg }, rem);
    ghostGate.placeAhead(runner, 22);
  };
  window.__zkGame.passGhostGate = () => ghostGate.pass(runner);
  const rivalEl = $('rival'), rivalTagEl = $('rivalTag'), rivalNameEl = $('rivalName'), rivalKgEl = $('rivalKg'), rivalFillEl = $('rivalFill');
  let rivalBeaten = false;

  function renderStreakUi() {
    const bar = $('streakBar');
    if (!bar) return;
    const st = readStreak(daySeedV);
    const tasks = dailyTasks(daySeedV);
    const doneCount = tasks.filter((t) => t.done).length;
    const bonusDone = allDailyDone(tasks);
    const streakLabel = st.count > 0
      ? `Серія ${st.count} ${st.count === 1 ? 'день' : st.count < 5 ? 'дні' : 'днів'}${st.shieldBonus ? ' · стартовий щит' : ''}`
      : 'Граємо щодня → щит з 2-го дня';
    const taskLabel = bonusDone ? 'Виконано 3/3 → +15% кг' : `Завдання ${doneCount}/3 → +15% кг`;
    bar.innerHTML = `<span class="${st.count >= 2 ? 'streakbar__fire' : ''}">${streakLabel}</span><span class="${bonusDone ? 'streakbar__bonus' : ''}">${taskLabel}</span>`;
    bar.toggleAttribute('data-hot', st.shieldBonus || bonusDone);
    bar.hidden = false;
  }

  function paintShareBonusTag() {
    const btn = $('shareCard');
    if (!btn) return;
    let tag = btn.querySelector('.share-bonus-tag');
    if (!hasShareBonusToday(daySeedV)) {
      if (!tag) {
        tag = document.createElement('span');
        tag.className = 'share-bonus-tag';
        tag.textContent = '+Щит';
        btn.append(tag);
      }
    } else {
      tag?.remove();
    }
  }

  function updateChase(lost, celebrate = true) {
    if (!rivalEl) return;
    const st = evalChase(chaseLadder, lost, chasePassed);
    lastChaseState = st.active ? st : null;
    if (!st.active) { rivalEl.hidden = true; ghostGate.hide(); return; }
    rivalEl.hidden = false;

    if (st.passedNow.length > 0) {
      ghostGate.pass(runner);
      if (celebrate) {
        chasePassed = st.passedCount;
        const msg = overtakeMessage(st.passedNow, st);
        if (msg) {
          popup({ text: msg.text, kind: 'power' });
          if (msg.tone === 'crown') sfx.power(); else sfx.comboUp(2);
        }
        clearTimeout(chaseFlashT);
        rivalEl.removeAttribute('data-flash');
        void rivalEl.offsetWidth;
        rivalEl.setAttribute('data-flash', '');
        chaseFlashT = setTimeout(() => rivalEl.removeAttribute('data-flash'), 480);
        if (rival && !rivalBeaten && lost > rival.kg) rivalBeaten = true;
      } else {
        chasePassed = st.passedCount;
      }
    }

    const canShowGhost = !st.isLeader && st.target && (st.target.kind === 'board' || st.target.kind === 'friend') && st.remaining > 0.05 && st.remaining <= 8;
    if (canShowGhost) {
      ghostGate.show(runner, st.target, st.remaining);
    } else if (ghostGate.getActiveId() && !ghostGate.getActiveId().startsWith('dbg-') && !ghostGate.isFading()) {
      ghostGate.hide();
    }

    let tag, name, val;
    if (st.isLeader) {
      tag = st.target.rank === 1 ? '#1 ДНЯ' : 'РЕКОРД';
      name = st.target.rank === 1 ? 'Ти лідер!' : st.target.label;
      val = `+${fmtKg(st.leadBy)} кг`;
    } else {
      tag = st.target.tag;
      name = st.target.label;
      val = `ще ${fmtKg(st.remaining)} кг`;
    }
    const p = st.progress.toFixed(3);
    const done = rivalBeaten && !st.isLeader;
    const k = `${tag}|${name}|${val}|${p}|${st.hot}|${st.isLeader}|${done}`;
    if (k === chaseKey) return;
    chaseKey = k;

    rivalTagEl.textContent = tag;
    rivalNameEl.textContent = name;
    rivalKgEl.textContent = val;
    rivalFillEl.style.setProperty('--p', p);
    rivalEl.toggleAttribute('data-hot', st.hot);
    rivalEl.toggleAttribute('data-leader', st.isLeader);
    rivalEl.toggleAttribute('data-done', done);
  }

  function initChase() {
    const bestKg = Math.max(bestToday(daySeedV)?.kg || 0, dayMeKg || 0);
    chaseLadder = buildLadder({
      mode,
      entries: dayEntries,
      rival,
      bestKg,
      myNick: nick.get(),
      eventActive: !!eventState?.active,
    });
    chasePassed = 0;
    chaseKey = '';
    updateChase(0, false);
  }

  runner.on('weight', ({ kg, lost: lostVal, delta }) => {
    const text = fmtKg(kg);
    setFlaps(kgEl, text, { animate: !!delta && !reduced, label: `${text} кг` });
    const lost = lostVal != null ? lostVal : 190 - kg;
    lostEl.textContent = lost >= 0 ? (lost > 100 ? `Експрес · −${fmtKg(lost)} кг` : `скинув ${fmtKg(lost)} кг`) : `набрав ${fmtKg(-lost)} кг`;
    lostEl.toggleAttribute('data-bad', lost < 0);
    if (delta) { weightEl.dataset.pulse = delta < 0 ? 'good' : 'bad'; clearTimeout(weightEl._t); weightEl._t = setTimeout(() => delete weightEl.dataset.pulse, 650); }
    updateChase(lost, true);
  });
  let lastNext = '';
  let activeBiome = null;
  const routeEl = document.querySelector('.route');
  runner.on('biome', (b) => { activeBiome = b; lastNext = ''; });
  runner.on('progress', ({ d }) => {
    const f = Math.min(1, d / FINISH);
    $('routeTrain').style.transform = `translateX(${f * railW}px)`;
    $('routeDone').style.transform = `scaleX(${f.toFixed(4)})`;
    const isExp = d >= FINISH;
    routeEl?.toggleAttribute('data-express', isExp);
    const nextI = STATIONS.findIndex(({ at }) => at > d);
    const txt = isExp
      ? `Коло ${runner.expressLap || 1}${activeBiome ? ` · ${activeBiome.short}` : ''} · +${nf.format(Math.floor((d - FINISH) / 10) * 10)} м`
      : nextI < 0 ? 'Кінцева' : `До ${STATIONS[nextI].gen} ${nf.format(Math.max(0, Math.ceil((STATIONS[nextI].at - d) / 10) * 10))} м`;
    if (txt !== lastNext) { $('routeNext').textContent = txt; lastNext = txt; stopEls.forEach((s, i) => s.toggleAttribute('data-on', STATIONS[i].at <= d)); }
  });
  const pips = [...document.querySelectorAll('.coach__pips i')];
  let coachKey = '';
  runner.on('coach', ({ gap }) => {
    const n = gap < 17 ? Math.ceil(((17 - gap) / 16) * 5) : 0;
    const v = (Math.round(Math.max(0, Math.min(1, (10 - gap) / 6)) * 20) / 20).toFixed(2);
    const torch = (Math.round(Math.max(0, Math.min(1, (16 - gap) / 10)) * 20) / 20).toFixed(2);
    const key = `${n}|${gap < 6}|${v}|${torch}`;
    if (key === coachKey) return;
    coachKey = key;
    pips.forEach((p, i) => p.toggleAttribute('data-on', i < n));
    $('coach').hidden = n === 0;
    $('coach').toggleAttribute('data-danger', gap < 6);
    $('vignette').style.opacity = v;
    $('torch').style.opacity = torch; $('torch').style.visibility = torch === '0.00' ? 'hidden' : 'visible';
  });
  const POWER_NAME = { boost: '«Тарпан»', shield: 'Кросівки', magnet: 'Магніт', jetpack: 'Ранець', board: 'Скейт' };
  const powers = {};
  runner.on('power', ({ kind, left }) => {
    let el = powers[kind];
    if (left <= 0) { el?.remove(); delete powers[kind]; return; }
    if (!el) {
      el = powers[kind] = document.createElement('div'); el.className = `power power--${kind}`;
      el.innerHTML = `<i class="power__ring"></i><span>${POWER_NAME[kind]}</span>`;
      $('powers').append(el);
    }
    const p = (Math.round(left * 60) / 60).toFixed(3);
    if (el._p !== p) { el._p = p; el.style.setProperty('--p', p); }
  });
  runner.on('heart', ({ n }) => {
    let el = powers.heart;
    if (n <= 0) { el?.remove(); delete powers.heart; return; }
    if (!el) { el = powers.heart = document.createElement('div'); el.className = 'power power--heart'; $('powers').append(el); }
    el.innerHTML = `${icons.heart}<span>Друге дихання${n > 1 ? ` ×${n}` : ''}</span>`;
  });
  // комбо «чистий біг»
  const comboEl = $('combo');
  runner.on('combo', ({ n, mult, up, lost }) => {
    if (!n) {
      comboEl.hidden = true;
      if (lost >= 12) popup({ text: `Комбо ${lost}: обнулилось`, kind: 'bad' });
      return;
    }
    comboEl.hidden = false;
    $('comboMult').textContent = `×${String(mult).replace('.', ',')}`;
    $('comboN').textContent = `${n} підряд`;
    if (up) {
      popup({ text: `Чистий біг ×${String(mult).replace('.', ',')}`, kind: 'power', label: 'кілограми йдуть швидше' });
      if (!reduced) comboEl.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    }
  });
  runner.on('boost', ({ on }) => $('speedlines').toggleAttribute('data-on', on && !reduced));
  runner.on('iron', ({ on }) => $('speedlines').toggleAttribute('data-on', (on || runner.p.boostT > 0) && !reduced));
  let bossHintT = 0;
  runner.on('boss', ({ active, id, name, hp, maxHp, hint }) => {
    const hud = $('bossHud');
    if (!hud) return;
    routeEl?.toggleAttribute('data-boss', !!active);
    if (!active) { hud.hidden = true; clearTimeout(bossHintT); if ($('parryBtn')) $('parryBtn').hidden = true; return; }
    hideHint();
    hud.hidden = false;
    $('bossName').textContent = name;
    $('bossHpText').textContent = `${hp} / ${maxHp}`;
    $('bossBar').style.transform = `scaleX(${maxHp > 0 ? Math.max(0, hp / maxHp).toFixed(4) : 0})`;
    const hintElBoss = $('bossHint');
    if (hintElBoss && hp === maxHp) {
      hintElBoss.textContent = hint || '';
      hintElBoss.hidden = !hint;
      clearTimeout(bossHintT);
      bossHintT = setTimeout(() => { hintElBoss.hidden = true; }, 3500);
    }
    if (id && shouldShowBossGuide(id, seenBosses)) {
      seenBosses = markBossSeen(id);
      const guide = getBossGuide(id, { touch, winter: WINTER });
      if (guide && $('bossGuide')) {
        $('bossGuideBadge').textContent = guide.badge;
        $('bossGuideTitle').textContent = guide.title;
        $('bossGuideLead').textContent = guide.lead;
        const list = $('bossGuideList');
        list.innerHTML = '';
        for (const item of guide.bullets) {
          const li = document.createElement('li');
          li.textContent = item;
          list.append(li);
        }
        runner.setGuidePause(true);
        show('bossGuide');
      }
    }
  });
  function closeBossGuide() {
    if (openScreen !== 'bossGuide') return;
    show(null);
    runner.setGuidePause(false);
  }
  $('bossGuideGo')?.addEventListener('click', closeBossGuide);
  runner.on('will', ({ pct, ready, active, left, lockout }) => {
    const btn = $('willBtn');
    if (!btn) return;
    btn.hidden = runner.state !== 'run';
    const fill = active ? Math.max(0, left) : lockout > 0 ? 0 : Math.max(0, pct / 100);
    btn.style.setProperty('--p', fill.toFixed(3));
    btn.toggleAttribute('data-ready', !!ready);
    btn.toggleAttribute('data-active', !!active);
    $('willLabel').textContent = active ? 'ЗАЛІЗНА БРОНЯ' : lockout > 0 ? `ПЕРЕЗАРЯД ${lockout}с` : ready ? 'ЗАЛІЗНА ВОЛЯ!' : `ВОЛЯ ${pct}%`;
  });
  const LOCK_ICO = '<svg class="ico depot__lock" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const UP_ICO = '<svg class="ico perkcard__up" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
  const renderSynergies = (syn) => {
    const box = $('synergyPills');
    if (!box) return;
    const active = syn?.active || [];
    box.hidden = !active.length;
    box.innerHTML = active.map((b) => {
      const info = BRANCHES[b];
      if (!info) return '';
      const icoName = b === 'agility' ? 'bolt' : b === 'strength' ? 'shield' : 'crown';
      return `<span class="synpill synpill--${b}" title="${info.synergyDesc}" aria-label="Синергія ${info.synergyTitle}: ${info.synergyDesc}">${icons[icoName] || ''}<span>${info.synergyTitle}</span></span>`;
    }).join('');
  };
  runner.on('synergies', renderSynergies);
  runner.on('perks', (list) => {
    const box = $('perkPills');
    if (!box) return;
    box.hidden = !list.length;
    box.innerHTML = list.map((entry) => {
      const id = typeof entry === 'string' ? entry : entry.id;
      const lv = typeof entry === 'string' ? 1 : (entry.lv || 1);
      const pk = PERK_MAP[id];
      if (!pk) return '';
      const ico = icons[pk.icon] || icons.bolt;
      const br = pk.branch || 'strength';
      return `<span class="perkpill perkpill--${br}" title="${pk.title} Lv.${lv}" aria-label="${pk.title} рівень ${lv}">${ico}${lv > 1 ? `<b>${lv}</b>` : ''}</span>`;
    }).join('');
  });
  runner.on('perkChoice', ({ options }) => {
    const modal = $('perkModal');
    if (!modal) return;
    if (!options) {
      modal.hidden = true;
      if (openScreen === 'perkModal') show(null);
      return;
    }
    hideHint();
    if ($('event')) $('event').hidden = true;
    const syn = computeBuildSynergies(runner.perks);
    const allContracts = options.length > 0 && options.every((o) => o.tag === 'Контракт');
    if ($('perkSub')) $('perkSub').textContent = allContracts ? 'Високий Експрес · контракт' : 'Боса подолано';
    if ($('perk-title')) $('perk-title').textContent = allContracts ? 'Обери умову забігу' : 'Обери підсилення';
    const meta = $('perkMeta');
    if (meta) {
      if (allContracts) {
        meta.textContent = 'Усі 9 навичок на максимумі. Контракти не дають безсмертя.';
      } else {
        meta.innerHTML = ['agility', 'strength', 'greed'].map((b) => {
          const info = BRANCHES[b];
          const pts = syn.points[b] || 0;
          const on = pts >= 3;
          return `<span class="perksheet__syn perksheet__syn--${b}"${on ? ' data-active=""' : ''}><i></i>${info.name} ${Math.min(3, pts)}/3</span>`;
        }).join('');
      }
      meta.hidden = false;
    }
    options.forEach((opt, i) => {
      const btn = $(`perkOpt${i}`);
      if (!btn) return;
      const ico = icons[opt.icon] || icons.bolt;
      const br = opt.branch || 'strength';
      const brInfo = BRANCHES[br];
      const isContract = opt.tag === 'Контракт';
      const nextLv = isContract ? 0 : (opt.nextLv || 1);
      const curLv = Math.max(0, nextLv - 1);
      const maxLv = isContract ? 0 : (opt.maxLv || 3);
      const eyebrow = isContract ? 'Контракт Експресу' : (brInfo?.name || opt.tag);
      const tagInner = isContract
        ? 'КОНТРАКТ'
        : (opt.isUpgrade ? `${UP_ICO}<span>LV.${nextLv}</span>` : `<span>LV.${nextLv}</span>`);
      const tagCls = !isContract && opt.isUpgrade ? 'perkcard__tag perkcard__tag--up' : 'perkcard__tag';
      const pips = isContract
        ? ''
        : `<span class="perkcard__pips" aria-hidden="true">${[0, 1, 2].map((idx) => {
            const st = idx < curLv ? 'filled' : idx === curLv ? 'next' : 'empty';
            return `<i data-state="${st}"></i>`;
          }).join('')}</span>`;
      const pts = syn.points[br] || 0;
      const stateText = isContract
        ? (opt.id === 'overdriveContract' ? 'До кінця забігу' : 'Миттєва дія')
        : (pts === 2 ? 'Відкриє синергію' : nextLv >= maxLv ? 'Максимум навички' : opt.isUpgrade ? 'Підсилення' : 'Нова навичка');
      btn.className = `perkcard perkcard--${br}${isContract ? ' perkcard--contract' : ''}`;
      btn.setAttribute('aria-label', `${opt.title}, ${eyebrow}${isContract ? '' : `, рівень ${nextLv} з ${maxLv}`}: ${opt.desc}`);
      btn.innerHTML = [
        `<div class="perkcard__eyebrow"><span class="perkcard__branch">${eyebrow}</span><span class="${tagCls}">${tagInner}</span></div>`,
        `<div class="perkcard__main"><span class="perkcard__ico" aria-hidden="true">${ico}</span><span class="perkcard__title">${opt.title}</span></div>`,
        `<span class="perkcard__desc">${opt.desc}</span>`,
        `<div class="perkcard__foot"><span class="perkcard__lvl">${pips}<span class="perkcard__state">${stateText}</span></span><kbd class="perkcard__kbd" aria-hidden="true">${i + 1}</kbd></div>`,
      ].join('');
    });
    show('perkModal');
  });
  $('perkOpt0')?.addEventListener('click', () => runner.choosePerk(0));
  $('perkOpt1')?.addEventListener('click', () => runner.choosePerk(1));
  $('willBtn')?.addEventListener('pointerdown', (e) => e.stopPropagation());
  $('willBtn')?.addEventListener('click', (e) => { e.stopPropagation(); runner.action('ult'); });
  $('parryBtn')?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    runner.action('down');
  });
  runner.on('parryWindow', ({ active }) => {
    if ($('parryBtn')) $('parryBtn').hidden = !active;
  });
  runner.on('saved', () => popup({ text: 'Кросівки врятували!', kind: 'power' }));
  runner.on('popup', popup);
  runner.on('shout', ({ text }) => shout(text));
  runner.on('station', ({ name }) => station(name));
  runner.on('event', (ev) => banner(ev));
  runner.on('say', ({ id, name }) => say(id, name));
  runner.on('stumble', () => { if (!reduced) document.body.animate([{ filter: 'none' }, { filter: 'saturate(.4) brightness(1.3)' }, { filter: 'none' }], { duration: 260 }); });
  runner.on('pause', (v) => {
    if (v) {
      const pm = $('pauseMeta');
      if (pm) {
        const lost = Math.max(0, runner.lostKg || 0);
        const dist = Math.max(0, Math.round(runner.d || 0));
        const bosses = runner.stats?.bosses || 0;
        const perksN = runner.perks?.size || 0;
        const parts = [`−${fmtKg(lost)} кг`, `${nf.format(dist)} м`];
        if (bosses > 0) parts.push(`Босів: ${bosses}`);
        if (perksN > 0) parts.push(`Перків: ${perksN}`);
        pm.textContent = parts.join(' · ');
        pm.hidden = false;
      }
      show('pause');
      sfx.rumble(0);
    } else if (openScreen === 'pause') {
      show(null);
    }
  });
  runner.on('busted', ({ reason }) => {
    $('hud').hidden = true;
    hideHint();
    $('event').hidden = true; $('station').hidden = true;
    for (const b of bubbles) b.el.hidden = true;
    body.dataset.gta = reason;
    $('gtaWord').textContent = reason === 'coach' ? 'СПІЙМАВ!' : 'ВРІЗАВСЯ!';
    $('gtaSub').textContent = reason === 'coach'
      ? GTA_CAUGHT[Math.floor(Math.random() * GTA_CAUGHT.length)]
      : GTA_CRASH[Math.floor(Math.random() * GTA_CRASH.length)];
    const g = $('gta');
    g.hidden = false;
    g.offsetWidth;
    g.dataset.on = '';
    if (!reduced) {
      $('gtaFlash').animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 380, easing: 'cubic-bezier(.16,1,.3,1)' });
      $('gtaBand').animate([
        { transform: 'scale(1.65)', opacity: 0 },
        { transform: 'scale(0.96)', opacity: 1, offset: 0.72 },
        { transform: 'scale(1)', opacity: 1 },
      ], { duration: 420, delay: 380, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both' });
    }
  });
  $('gta').addEventListener('pointerdown', () => runner.skipEnd());
  runner.on('end', (result) => onEnd(result));

  const pv = runner.tmpV.clone();
  function screenOf(obj, dy) {
    pv.copy(obj.position); pv.y += dy; pv.project(runner.camera);
    return { x: (pv.x * 0.5 + 0.5) * innerWidth, y: (-pv.y * 0.5 + 0.5) * innerHeight, behind: pv.z > 1 };
  }
  function popup({ text, kind, label, kg }) {
    if (eventState?.active && kind === 'bad' && kg > 0 && label) label = `АНТИБОНУС! · ${label}`;
    const box = $('popups');
    const same = kg != null && [...box.children].find((c) => c.dataset.label === label && c.getAnimations()[0]?.currentTime < 500);
    if (same) {
      same.dataset.kg = +same.dataset.kg + kg; same.dataset.n = +same.dataset.n + 1;
      same.firstChild.textContent = `${fmtDelta(+same.dataset.kg)} ×${same.dataset.n}`;
      same.getAnimations()[0].currentTime = 170;
      return;
    }
    if (box.children.length > 4) box.firstChild.remove();
    const s = screenOf(runner.kirill.object, 2.2);
    const el = document.createElement('div');
    el.className = `pop pop--${kind}`;
    el.innerHTML = `<b></b>${label ? '<span></span>' : ''}`;
    el.firstChild.textContent = text; if (label) el.lastChild.textContent = label;
    if (kg != null) { el.dataset.kg = kg; el.dataset.n = 1; el.dataset.label = label; }
    // сили й комбо — окремий ярус над сценою, щоб не налізати на «−0,3 кг» біля Кирила
    const big = kind === 'power';
    const stack = [...box.children].filter((c) => (c.dataset.big === '1') === big && c.getAnimations().some((a) => a.currentTime < (big ? 900 : 300))).length;
    if (big) {
      el.dataset.big = '1';
      el.style.left = `${innerWidth / 2}px`; el.style.top = `${innerHeight * 0.47 - stack * 56}px`;
    } else {
      const x = s.x + (stack % 2 ? 46 : -46) * Math.min(stack, 1);
      el.style.left = `${Math.min(innerWidth - 80, Math.max(80, x))}px`; el.style.top = `${s.y - stack * 34}px`;
    }
    box.append(el);
    el.animate(reduced
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }]
      : [{ transform: 'translate(-50%,-80%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-110%) scale(1.08)', opacity: 1, offset: 0.18 },
        { transform: 'translate(-50%,-180%) scale(1)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%,-230%) scale(.96)', opacity: 0 }],
    { duration: kind === 'power' ? 1300 : 950, easing: 'cubic-bezier(.16,1,.3,1)' }).finished.then(() => el.remove(), () => el.remove());
  }
  // бульбашки: тренер (біла/червона) і Кирило (жовта рамка)
  const bubbles = [{ el: $('bubble'), t: 0, of: () => runner.coach.object, dy: 2.25 }, { el: $('say'), t: 0, of: () => runner.kirill.object, dy: 2.5 }];
  function shout(text) {
    const b = bubbles[0];
    b.el.textContent = text; b.el.toggleAttribute('data-red', text === 'СПІЙМАВ!');
    b.el.hidden = false; b.t = 1.5;
    if (!reduced) b.el.animate([{ scale: '.4', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.34,1.56,.64,1)' });
  }
  function say(id, name) {
    const text = typeof SAY[id] === 'function' ? SAY[id](name) : SAY[id];
    if (!text) return;
    const b = bubbles[1];
    b.el.textContent = text; b.el.hidden = false; b.t = 2.2;
    if (!reduced) b.el.animate([{ scale: '.4', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    if (voice.list?.includes(id) && sfx.enabled) { voice.el?.pause(); voice.el = new Audio(`/audio/kirill/${id}.mp3`); voice.el.volume = 0.9; voice.el.play().catch(() => {}); }
  }
  function followBubbles(dt) {
    for (const b of bubbles) {
      if (b.el.hidden) continue;
      b.t -= dt;
      if (b.t <= 0 && runner.state === 'run') { b.el.hidden = true; continue; }
      const o = b.of();
      let s = o.visible ? screenOf(o, b.dy) : null;
      if (!s || s.behind || s.y > innerHeight - 40) s = { x: innerWidth / 2, y: innerHeight - 40 };
      b.el.style.transform = `translate(${Math.min(innerWidth - 90, Math.max(90, s.x)).toFixed(1)}px, ${Math.max(150, s.y).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
  async function station(name) {
    const el = $('station');
    el.hidden = false;
    $('stationFlaps').dataset.len = name.length; $('stationFlaps').replaceChildren();
    setFlaps($('stationFlaps'), name.toUpperCase(), { animate: !reduced, label: name });
    if (!reduced) el.animate([{ transform: 'translate(-50%, -20px)', opacity: 0 }, { transform: 'translate(-50%, 0)', opacity: 1 }], { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)' });
    clearTimeout(el._t);
    el._t = setTimeout(() => {
      const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, easing: 'cubic-bezier(.83,0,.17,1)' });
      a.finished.then(() => { el.hidden = true; }, () => { el.hidden = true; });
    }, 2400);
  }
  // оголошення перегону й подій траси (тунель, міст, ларьок, зелена хвиля)
  const SEG_IDS = ['depot', 'rush', 'repair'];
  function banner({ id, title, text }) {
    const el = $('event');
    $('eventLabel').textContent = SEG_IDS.includes(id) ? 'Перегін' : 'Попереду';
    $('eventTitle').textContent = title; $('eventText').textContent = text;
    el.dataset.kind = id; el.hidden = false;
    if (!reduced) el.animate([{ transform: 'translate(-50%, 16px)', opacity: 0 }, { transform: 'translate(-50%, 0)', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
    clearTimeout(el._t);
    el._t = setTimeout(() => {
      const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.83,0,.17,1)' });
      a.finished.then(() => { el.hidden = true; }, () => { el.hidden = true; });
    }, 2000);
  }

  // --- підказка керування на першому забігу
  const hintEl = $('swipeHint');
  let hintTimer = 0, hintShown = false;
  try { hintShown = localStorage.getItem('zk:hint') === '1'; } catch { /* приватний режим */ }
  const hideHint = () => {
    clearTimeout(hintTimer);
    if (!hintEl.hidden) hintEl.hidden = true;
    if (!hintShown) { hintShown = true; try { localStorage.setItem('zk:hint', '1'); } catch { /* приватний режим */ } }
  };
  runner.on('run', () => {
    if (hintShown) return;
    hintEl.innerHTML = touch
      ? '<b>← →</b> колія &nbsp;·&nbsp; <b>↑</b> стрибок &nbsp;·&nbsp; <b>↓</b> підкат'
      : '<b>← →</b> колія &nbsp;·&nbsp; <b>↑ / Пробіл</b> стрибок &nbsp;·&nbsp; <b>↓</b> підкат';
    hintEl.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(hideHint, 4500);
  });

  // --- ввід
  bindInput($('stage'), (a) => {
    if (openScreen === 'start' && a === 'jump') return;
    if (runner.state === 'run' && a !== 'pause') hideHint();
    runner.action(a);
  });
  $('pauseBtn').addEventListener('click', () => runner.pause(true));
  $('resume').addEventListener('click', () => runner.pause(false));
  $('restart').addEventListener('click', () => { runner.pause(false); again(); });
  addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return; // Escape закриває блок банки, а не паузу; Enter не перезапускає
    if (openScreen === 'bossGuide' && ['Enter', 'Space', 'Escape', 'NumpadEnter'].includes(e.code)) { e.preventDefault(); closeBossGuide(); return; }
    if (!$('gta').hidden && ['Escape', 'Space', 'Enter', 'NumpadEnter'].includes(e.code)) { e.preventDefault(); runner.skipEnd(); return; }
    if (e.code === 'Escape' && openScreen === 'pause') { e.preventDefault(); runner.pause(false); }
    // миттєвий рестарт з екрана результату: Enter, R або пробіл (не в полі ніку і не на іншій кнопці)
    if (openScreen === 'end' && ['Enter', 'KeyR', 'Space', 'NumpadEnter'].includes(e.code) && !e.target.closest?.('input, a, button:not(#again)')) { e.preventDefault(); again(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (runner.state === 'run') runner.pause(true); sfx.suspend(); }
    else sfx.resume();
  });

  // --- цикл
  let last = performance.now();
  runner.renderer.setAnimationLoop((t) => {
    const dt = Math.max(0, (t - last) / 1000); last = t;
    if (!warm) return;
    runner.frame(dt);
    ghostGate.update(runner, Math.min(dt, 0.05));
    boards?.update(runner);
    followBubbles(Math.min(dt, 0.05));
  });

  // --- старт
  fillTicket();
  Promise.all([warmed, new Promise((r) => setTimeout(r, reduced ? 100 : 650))]).then(() => {
    $('loader').setAttribute('data-out', ''); $('loader').setAttribute('aria-busy', 'false');
    show('start');
  });

  function setMode(m) {
    if (m === mode) return;
    mode = m; sfx.lane();
    runSeed = mode === 'day' ? daySeedV : freshSeed();
    runner.reset(runSeed); resetHud(); fillTicket();
  }
  $('modeDay').addEventListener('click', () => setMode('day'));
  $('modeFree').addEventListener('click', () => setMode('free'));

  async function go(first, quick = false) {
    $('gta').hidden = true; $('gta').removeAttribute('data-on'); delete body.dataset.gta;
    await Promise.race([sfx.firstTouch(), new Promise((r) => setTimeout(r, 700))]); paintSound();
    if (mode === 'day' && localSeed() !== runSeed && navigator.onLine) { // ніч минула — нова траса
      const s = await Promise.race([daySeed(), new Promise((r) => setTimeout(() => r({ seed: runSeed }), 2000))]);
      if (s.seed !== runSeed) { runSeed = s.seed; runner.reset(runSeed); }
    }
    show(null);
    if (hooks.beforeRun) {
      $('hud').hidden = true;
      const ctx = { runner, scene: runner.scene, camera: runner.camera, renderer: runner.renderer, startKg: 190, firstRun: first };
      try { await hooks.beforeRun(ctx); } catch (e) { console.error('beforeRun', e); }
      if (ctx.startKg !== 190) {
        runner.kg = runner.shownKg = Math.max(90, Math.min(250, ctx.startKg));
        runner.lostKg = 190 - runner.kg;
      }
    }
    $('hud').hidden = false; measure();
    if ($('willBtn')) $('willBtn').hidden = false;
    const streakNow = touchStreak(daySeedV);
    const shareShield = consumeShareBonus(daySeedV);
    const tasksDone = allDailyDone(dailyTasks(daySeedV));
    runner.setDailyBonus(tasksDone);
    renderStreakUi();
    paintShareBonusTag();
    initChase();
    runner.start(quick);
    if (streakNow.shieldBonus || shareShield) {
      runner.startRunShield(shareShield ? 7 : 5);
      popup({ text: 'Стартовий щит!', kind: 'power', label: shareShield ? 'бонус за сторіс' : `серія ${streakNow.count} дні` });
    } else if (tasksDone) {
      popup({ text: '+15% кг бонус!', kind: 'power', label: 'усі 3 завдання дня' });
    }
    firstRun = false;
    track('game_start', { m: mode });
  }
  $('go').addEventListener('pointerdown', () => sfx.firstTouch(), { once: true });
  $('go').addEventListener('click', () => go(firstRun));

  function again() {
    if (openScreen !== 'end' && openScreen !== 'pause' && openScreen) return;
    $('end').hidden = true;
    track('run_again');
    if (mode === 'free') runSeed = freshSeed(); // вільний забіг — щоразу нова траса
    runner.reset(runSeed);
    resetHud();
    go(false, true);
  }
  $('again').addEventListener('click', again);

  function resetHud() {
    $('gta').hidden = true; $('gta').removeAttribute('data-on'); delete body.dataset.gta;
    Object.values(powers).forEach((p) => p.remove()); for (const k in powers) delete powers[k];
    $('speedlines').removeAttribute('data-on'); $('vignette').style.opacity = 0; $('torch').style.opacity = 0; $('torch').style.visibility = 'hidden'; coachKey = '';
    for (const b of bubbles) b.el.hidden = true;
    $('event').hidden = true; $('station').hidden = true; comboEl.hidden = true;
    $('coach').hidden = true; $('coach').removeAttribute('data-danger');
    if ($('bossHud')) $('bossHud').hidden = true;
    if ($('parryBtn')) $('parryBtn').hidden = true;
    ghostGate.hide();
    if ($('perkPills')) { $('perkPills').hidden = true; $('perkPills').innerHTML = ''; }
    if ($('synergyPills')) { $('synergyPills').hidden = true; $('synergyPills').innerHTML = ''; }
    if ($('willBtn')) { $('willBtn').hidden = true; $('willBtn').removeAttribute('data-ready'); $('willBtn').removeAttribute('data-active'); }
    if ($('perkModal')) $('perkModal').hidden = true;
    if ($('bossGuide')) $('bossGuide').hidden = true;
    runner.setGuidePause(false);
    clearTimeout(chaseFlashT);
    rivalBeaten = false; chasePassed = 0; chaseKey = '';
    if (rivalEl) {
      rivalEl.hidden = true;
      rivalEl.removeAttribute('data-done');
      rivalEl.removeAttribute('data-hot');
      rivalEl.removeAttribute('data-leader');
      rivalEl.removeAttribute('data-flash');
    }
    setFlaps(kgEl, fmtKg(190), { animate: false }); lostEl.textContent = 'скинув 0,0 кг'; lostEl.removeAttribute('data-bad');
  }

  // --- кінець забігу
  async function onEnd(result) {
    $('gta').hidden = true; $('gta').removeAttribute('data-on');
    lastResult = result;
    lastRank = null;
    track('run_end', { dist: Math.round(result.distance), st: result.station, why: result.reason, kg: Math.round(result.kg) });
    if (result.reason === 'finish' && hooks.finale) {
      $('hud').hidden = true;
      try { await hooks.finale(result, { runner, scene: runner.scene, camera: runner.camera, renderer: runner.renderer }); } catch (e) { console.error('finale', e); }
    }
    const finish = result.reachedFinish, gained = result.weight > 190;
    const end = $('end');
    end.dataset.reason = finish ? 'finish' : result.reason;
    $('endStamp').textContent = result.express ? 'ЕКСПРЕС!' : finish ? 'ФІНІШ!' : result.reason === 'coach' ? 'СПІЙМАВ!' : 'БАХ!';
    $('end-title').textContent = finish ? 'Нове життя пройдено!' : result.reason === 'coach' ? 'Спіймав!' : 'Врізався';
    $('endLabel').textContent = finish ? 'Кінцева · Нове життя' : mode === 'day' ? `Рейс дня · ${dayLabel(runSeed)}` : 'Вільний забіг';
    $('endText').textContent = result.express ? 'Нове життя позаду, ти рвонув у Експрес на рекорд!'
      : finish ? 'Добіг до кінцевої! Потяг у депо «Нове життя».'
      : result.reason === 'coach' ? r3(CAUGHT) : r3(CRASH);
    const kgEl2 = $('endKg');
    kgEl2.textContent = gained ? `+${fmtKg(result.weight - 190)} кг` : `−${fmtKg(result.kg)} кг`;
    kgEl2.toggleAttribute('data-bad', gained);
    document.querySelector('.result__pre').textContent = gained ? 'Кирило набрав' : 'Я скинув за Кирила';
    const st = STATIONS[result.station];
    $('endMeta').textContent = `${nf.format(result.distance)} м · ${result.station === 0 ? 'ще в Лозовій' : finish ? 'кінцева' : `добіг до ${st.gen}`}${result.stats.bosses ? ` · босів ${result.stats.bosses}` : ''}${result.stats.maxCombo >= 3 ? ` · комбо ${result.stats.maxCombo}` : ''}${result.stats.nearMisses >= 2 ? ` · уворотів ${result.stats.nearMisses}` : ''}`;
    const depotRes = saveDepotRun(result);
    depot = depotRes.depot;
    renderDepot();
    syncRookieUi();
    // друг або лідерборд-гонка
    const er = $('endRival');
    if (rival) {
      er.hidden = false;
      const diff = Math.round((result.kg - rival.kg) * 10) / 10;
      er.textContent = diff > 0 ? `Побив рекорд ${rival.nick || 'друга'} на ${fmtKg(diff)} кг!` : `До рекорду ${rival.nick || 'друга'} бракує ${fmtKg(-diff || 0.1)} кг`;
      er.toggleAttribute('data-done', diff > 0);
      er.removeAttribute('data-close');
    } else if (!gained && result.kg > 0) {
      const sum = endChaseSummary(chaseLadder, result.kg, fmtKg);
      if (sum) {
        er.hidden = false;
        er.textContent = sum.text;
        er.toggleAttribute('data-done', !!sum.done);
        er.toggleAttribute('data-close', !sum.done);
      } else {
        er.hidden = true;
      }
    } else er.hidden = true;
    // досягнення і завдання дня
    lastAch = checkRun(result, { beatFriend: rival && result.kg > rival.kg });
    const ach = $('endAch');
    const achList = [...lastAch, ...depotRes.newlyUnlocked.map((s) => ({ title: `Форма «${s.name}»`, text: `${s.hint} · відкрито в Депо` }))];
    ach.hidden = !achList.length;
    ach.innerHTML = achList.map(() => `<span class="achip"><b></b><span></span></span>`).join('');
    [...ach.children].forEach((c, i) => { c.querySelector('b').textContent = achList[i].title; c.querySelector('span').textContent = achList[i].text; c.title = achList[i].text; });
    const endEv = $('endEvent');
    if (endEv) {
      if (eventState?.active && !gained && result.kg > 0) {
        eventState.total_kg = Number(eventState.total_kg || 0) + Math.min(MAX_RUN_KG, result.kg);
        eventState.runs = Number(eventState.runs || 0) + 1;
        renderEvBox();
        const goal = Math.max(1, Number(eventState.goal_kg) || EVENT_GOAL_KG);
        const total = Math.round(eventState.total_kg);
        if (result.kg >= 45) {
          endEv.setAttribute('data-hero', '');
          endEv.innerHTML = `<b>★ ПРОТИ АНТИБОНУСУ · −45+ КГ</b><span>Повторив результат Кирила! Золотий штамп уже на картці «У сторіс»</span>`;
        } else {
          endEv.removeAttribute('data-hero');
          endEv.innerHTML = `<b>+${fmtKg(result.kg)} кг у народні −${nf.format(goal)} кг</b><span>Разом −${nf.format(total)} / ${nf.format(goal)} кг · до штампу ще ${fmtKg(45 - result.kg)} кг</span>`;
        }
        endEv.hidden = false;
      } else {
        endEv.hidden = true;
      }
    }
    paintTasks($('endTasks'), addToDaily(daySeedV, result));
    renderStreakUi();
    paintShareBonusTag();
    // рекорд — лише «Рейс дня»; якщо нік уже збережено — автозапис кращого результату без зайвого кліку
    const fresh = mode === 'day' && saveBest(runSeed, result);
    const form = $('record'), bar = $('recordBar'), msg = $('recordMsg'), input = $('nick'), btn = $('recordBtn'), editBtn = $('recordEdit');
    const canRecord = mode === 'day' && result.durationMs >= 5000 && result.kg > 0;
    form.hidden = !canRecord; $('freeNote').hidden = mode === 'day';
    btn.hidden = false; btn.disabled = false; input.disabled = false; input.removeAttribute('aria-invalid');
    bar.hidden = false; editBtn.hidden = true;
    const savedNick = nick.get();
    input.value = savedNick; msg.removeAttribute('data-tone');
    msg.textContent = fresh ? 'Новий особистий рекорд сьогодні! Запиши в топ' : '';
    if (canRecord && savedNick && fresh) autoSubmitRecord(result, savedNick);
    $('shareMsg').textContent = '';
    routeLine();
    show('end');
    pwa.onGameEnd();
    track('result_shown');
    if (!reduced) $('endStamp').animate([{ transform: 'rotate(-14deg) scale(2.4)', opacity: 0 }, { transform: 'rotate(-14deg) scale(.92)', opacity: 1, offset: 0.7 }, { transform: 'rotate(-14deg) scale(1)', opacity: 1 }],
      { duration: 520, delay: 180, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
    if (lastAch.length) setTimeout(() => sfx.comboUp(2), 400);
    hooks.result.forEach((f) => { try { f(result); } catch (e) { console.error(e); } });
  }

  // Рядок про потяг до фіналу під «Ще раз»: не частіше раз на сесію, жодних попапів під час забігу
  let routeShown = false;
  try { routeShown = sessionStorage.getItem('zk:route-line') === '1'; } catch { /* приватний режим */ }
  function routeLine() {
    const el = $('endRoute');
    if (routeShown) { el.hidden = true; return; }
    routeP.then((r) => {
      if (!r || openScreen !== 'end') return;
      routeShown = true;
      try { sessionStorage.setItem('zk:route-line', '1'); } catch { /* приватний режим */ }
      const n = r.count;
      $('endRouteText').textContent = n
        ? `Цей забіг на паливі ${nf.format(n)} ${n % 10 === 1 && n % 100 !== 11 ? 'пасажира' : 'пасажирів'}.`
        : 'Потяг до фіналу чекає першого пасажира.';
      el.hidden = false;
    });
  }
  $('endRouteLink').addEventListener('click', () => track('train_click', { from: 'game_end' }));
  $('endAvenue')?.addEventListener('click', () => track('avenue_click', { where: 'game_result' }));

  $('shareCard').addEventListener('click', async () => {
    if (!lastResult) return;
    const msg = $('shareMsg'); msg.removeAttribute('data-tone'); msg.textContent = 'Друкуємо квиток…';
    const antiBonus = Boolean(eventState?.active && lastResult.weight <= 190 && lastResult.kg >= 45);
    const rankLabel = rankBadgeText({ ...(lastRank || {}), bestRankBeaten: lastChaseState?.bestRankBeaten, isLeader: lastChaseState?.isLeader });
    const blob = await renderCard({ ...lastResult, reason: lastResult.reason }, { achievements: lastAch, daily: mode === 'day', antiBonus, rankLabel });
    const url = challengeUrl({ kg: lastResult.kg, nick: nick.get(), seed: mode === 'day' ? runSeed : null });
    const r = await shareCard(blob, { text: `Я скинув за Кирила ${fmtKg(lastResult.kg)} кг. Твоя черга!`, url });
    let bonusNote = '';
    if (r === 'shared' || r === 'downloaded') {
      track('share', { k: 'card' });
      if (grantShareBonus(daySeedV)) { bonusNote = ' · +щит на наступний забіг!'; paintShareBonusTag(); }
    }
    if (r === 'downloaded' && touch) showCard(blob);
    msg.dataset.tone = 'ok';
    msg.textContent = r === 'shared' ? `Надіслано!${bonusNote}` : r === 'downloaded' ? `${touch ? 'Затисни картинку, щоб зберегти' : 'Картку збережено: кидай у сторіс'}${bonusNote}` : '';
  });
  $('shareLink').addEventListener('click', async () => {
    if (!lastResult) return;
    const url = challengeUrl({ kg: lastResult.kg, nick: nick.get(), seed: mode === 'day' ? runSeed : null });
    const r = await shareLink({ text: `Я скинув за Кирила ${fmtKg(lastResult.kg)} кг. Поб'єш?`, url });
    let bonusNote = '';
    if (r === 'shared' || r === 'copied') {
      track('share', { k: 'link' });
      if (grantShareBonus(daySeedV)) { bonusNote = ' · +щит на наступний забіг!'; paintShareBonusTag(); }
    }
    const msg = $('shareMsg'); msg.dataset.tone = r === 'fail' ? 'err' : 'ok';
    msg.textContent = r === 'copied' ? `Посилання скопійовано: кидай другу${bonusNote}` : r === 'shared' ? `Надіслано!${bonusNote}` : r === 'fail' ? 'Не вийшло скопіювати' : '';
  });
  // у вбудованих браузерах Instagram/TikTok завантаження часто не працює — показуємо картинку на весь екран
  function showCard(blob) {
    const box = document.createElement('div'); box.className = 'cardview'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Картка для сторіс');
    const img = new Image(); img.src = URL.createObjectURL(blob); img.alt = `Я скинув за Кирила ${fmtKg(lastResult.kg)} кг`;
    const close = document.createElement('button'); close.className = 'icon-btn cardview__close'; close.type = 'button'; close.setAttribute('aria-label', 'Закрити'); close.innerHTML = icons.close;
    const tip = document.createElement('p'); tip.textContent = 'Затисни картинку, щоб зберегти';
    box.append(img, tip, close); document.body.append(box);
    close.onclick = () => { box.remove(); URL.revokeObjectURL(img.src); };
  }

  async function saveRecord(run, name, { auto = false } = {}) {
    const bar = $('recordBar'), input = $('nick'), msg = $('recordMsg'), btn = $('recordBtn'), editBtn = $('recordEdit');
    const sayMsg = (text, tone) => { msg.textContent = text; if (tone) msg.dataset.tone = tone; else msg.removeAttribute('data-tone'); };
    btn.disabled = true; btn.setAttribute('data-loading', '');
    if (auto) bar.hidden = true;
    sayMsg(auto ? `Записуємо рекорд (${name})…` : 'Компостуємо квиток…');
    try {
      const r = await submitRecord(run, name);
      if (lastResult !== run) return;
      nick.set(r.nick || name);
      lastRank = { rankDay: r.rankDay, rankWeek: r.rankWeek };
      sayMsg(`У топі! №${r.rankDay} за сьогодні · №${r.rankWeek} за тиждень (${r.nick || name})`, 'ok');
      bar.hidden = true; editBtn.hidden = false;
      refreshBoard().catch(() => {});
      hooks.result.forEach((f) => { try { f({ ...run, record: r }); } catch { /* S5 */ } });
    } catch (err) {
      if (lastResult !== run) return;
      const code = err.code;
      bar.hidden = false; btn.disabled = false;
      if (code in NICK_ERRORS) { input.setAttribute('aria-invalid', 'true'); sayMsg(NICK_ERRORS[code], 'err'); if (!auto) input.focus(); }
      else if (code === 'queued') { nick.set(name); sayMsg('Немає мережі: рекорд у черзі, надішлемо сам.', 'ok'); bar.hidden = true; editBtn.hidden = false; }
      else sayMsg({
        implausible: 'Цей забіг не схожий на справжній: рекорд не прийнято.', bad_values: 'Цей забіг не схожий на справжній: рекорд не прийнято.',
        bad_seed: 'Рейс дня вже змінився: цей забіг не зарахуємо.', too_fast: 'Зачекай кілька секунд і спробуй ще.',
        rate_limited: 'На сьогодні рекордів досить. Повертайся завтра.',
      }[code] || 'Щось пішло не так. Спробуй ще раз.', 'err');
    } finally { btn.removeAttribute('data-loading'); }
  }
  function autoSubmitRecord(run, savedNick) { saveRecord(run, savedNick, { auto: true }); }

  $('recordEdit').addEventListener('click', () => {
    $('recordBar').hidden = false; $('recordBtn').disabled = false; $('nick').disabled = false;
    $('recordEdit').hidden = true; $('nick').focus(); $('nick').select();
  });

  $('record').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('nick'), msg = $('recordMsg');
    const name = input.value.trim().replace(/\s+/g, ' ');
    if (!name) { input.setAttribute('aria-invalid', 'true'); msg.textContent = NICK_ERRORS.nick_empty; msg.dataset.tone = 'err'; input.focus(); return; }
    if (!lastResult || mode !== 'day') return;
    await saveRecord(lastResult, name);
  });
  $('nick').addEventListener('input', (e) => e.target.removeAttribute('aria-invalid'));

  function renderDepot() {
    const grid = $('depotGrid'), hint = $('depotHint');
    if (!grid) return;
    grid.innerHTML = SKINS.map((s) => {
      const ok = isSkinUnlocked(s, depot);
      const eq = depot.skin === s.id;
      const dAttr = s.donor ? ` data-donor="${s.donor}"` : '';
      return `<button class="depot__chip" type="button" data-skin="${s.id}"${dAttr} aria-pressed="${eq}" ${ok ? '' : 'data-locked=""'} title="${s.hint}">${ok ? '' : LOCK_ICO}<span>${s.name}</span></button>`;
    }).join('');
    const cur = SKINS.find((s) => s.id === depot.skin) || SKINS[0];
    if (hint) hint.textContent = `${cur.name} · ${depot.bossesTotal ? `босів ${depot.bossesTotal} · ` : ''}${nf.format(Math.round(depot.totalKg))} кг`;
  }
  $('depotGrid')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-skin]');
    if (!b) return;
    const id = b.dataset.skin;
    const skin = SKINS.find((s) => s.id === id);
    if (!skin) return;
    if (!isSkinUnlocked(skin, depot)) {
      if ($('depotHint')) $('depotHint').textContent = `Закрито: ${skin.hint}`;
      sfx.bump();
      return;
    }
    depot = setEquippedSkin(id);
    runner.setSkin(depot.skin);
    sfx.lane();
    renderDepot();
  });

  async function refreshBoard() {
    const L = await dayLeader();
    if (!L) return null;
    if (Array.isArray(L.entries)) dayEntries = L.entries;
    if (L.me?.kg) dayMeKg = Math.max(dayMeKg, Number(L.me.kg) || 0);
    return L;
  }

  async function fillTicket() {
    renderDepot();
    const day = mode === 'day';
    $('modeDay').setAttribute('aria-pressed', day); $('modeFree').setAttribute('aria-pressed', !day);
    $('modeLabel').textContent = day ? 'Одна траса на всіх' : 'Щоразу нова траса';
    $('seedLabel').textContent = day ? `${dayLabel(runSeed)} · № ${String(runSeed).slice(4)}` : `№ ${String(runSeed).slice(-4)}`;
    const b = day && bestToday(runSeed);
    $('best').hidden = !(b && b.kg > 0);
    if (b && b.kg > 0) $('best').innerHTML = `Твій кращий сьогодні: <b>−${fmtKg(b.kg)} кг</b>`;
    if (rival) {
      const rc = $('rivalCall'); rc.hidden = false;
      rc.textContent = `${rival.nick ? `«${rival.nick}»` : 'Друг'} скинув за Кирила ${fmtKg(rival.kg)} кг. Твоя черга!`;
    }
    paintTasks($('tasks'), dailyTasks(daySeedV));
    renderStreakUi();
    paintShareBonusTag();
    boardP.then((board) => {
      const ep = board?.weighIns?.at(-1)?.episode;
      if (!ep) return;
      const mEl = $('mission');
      mEl.textContent = `Місія ефіру №${ep}: ${MISSIONS[(ep - 1) % MISSIONS.length]}`;
      mEl.hidden = false;
    });
    controls();
    const el = $('leader');
    if (!day) { el.textContent = 'Тренування без рекордів: для розминки й завдань дня'; return; }
    el.textContent = 'Одна траса на всіх до півночі';
    const L = await refreshBoard();
    if (!L || mode !== 'day') return;
    if (!L.leader) { el.textContent = 'Сьогодні ще ніхто не біг. Будь першим!'; return; }
    el.textContent = 'Лідер дня: ';
    const n = document.createElement('b'); n.textContent = `${L.leader.nick} · −${fmtKg(L.leader.kg)} кг`;
    n.style.color = 'var(--ink-100)'; n.title = L.leader.nick;
    el.append(n);
  }
  function paintTasks(ul, tasks) {
    ul.innerHTML = tasks.map(() => '<li><i></i><span></span><b></b></li>').join('');
    [...ul.children].forEach((li, i) => {
      const t = tasks[i];
      li.toggleAttribute('data-done', t.done); li.toggleAttribute('data-new', !!t.justDone);
      li.style.setProperty('--p', (t.have / t.goal).toFixed(3));
      li.querySelector('span').textContent = t.text;
      li.querySelector('b').textContent = t.done ? 'Є!' : `${nf.format(Math.floor(t.have))}/${nf.format(t.goal)}`;
    });
  }
  function controls() {
    const arrow = (d) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const list = touch
      ? [[arrow('<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>'), 'Свайп: колія'], [arrow('<path d="M12 20V4M7 9l5-5 5 5"/>'), 'Вгору: стрибок'],
        [arrow('<path d="M12 4v16M7 15l5 5 5-5"/>'), 'Вниз: підкат / відбив'], [arrow('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'), '×2 тап: Воля']]
      : [['<kbd>←</kbd>', '<kbd>→</kbd> або A D'], ['<kbd>↑</kbd>', 'стрибок, W / Space'], ['<kbd>↓</kbd>', 'підкат / відбив'], ['<kbd>E</kbd>', 'Залізна воля']];
    $('controls').innerHTML = list.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join('');
  }
}

const freshSeed = () => 1 + Math.floor(Math.random() * 2147483646);
const dayLabel = (s) => { s = String(s); return s.length === 8 ? `${s.slice(6, 8)}.${s.slice(4, 6)}` : ''; };
const r3 = (a) => a[Math.floor(Math.random() * a.length)];
