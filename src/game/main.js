// Гра «Залізний хлопець»: экраны, HUD, загрузка, рекорды. Тяжёлое (three.js, модели) грузится лениво за экраном прибытия поезда.
import { setFlaps, fmtKg } from '../flap.js';
import { icons } from '../icons.js';
import { logEvent } from '../data.js';
import { sfx } from './audio.js';
import { daySeed, dayLeader, submitRecord, flushQueue, nick, bestToday, saveBest, NICK_ERRORS } from './net.js';
import { localSeed } from './rng.js';
import { hooks } from './hooks.js';
import { ROUTE as STATIONS, FINISH_AT as FINISH } from './route.js';

const $ = (id) => document.getElementById(id);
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

// ---------------------------------------------------------------- звук
function paintSound() {
  const on = sfx.enabled;
  for (const b of document.querySelectorAll('[data-sound]')) {
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', on ? 'Вимкнути звук' : 'Увімкнути звук');
    const ico = b.querySelector('.ico'); if (ico) ico.outerHTML = icons[on ? 'soundOn' : 'soundOff'];
    const l = b.querySelector('[data-sound-label]'); if (l) l.textContent = on ? 'Звук увімкнено' : 'Звук вимкнено';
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

// ---------------------------------------------------------------- нет WebGL
function hasWebGL() {
  if (q.get('nogl') === '1') return false;
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
if (!hasWebGL()) {
  $('loader').hidden = true; show('nogl');
  const st = document.querySelector('[data-word="status"]');
  const words = ['ЗАТРИМКА', 'НЕ ЇДЕ', 'ЧЕКАЄМО'];
  let i = 0; setFlaps(st, words[0], { animate: false });
  if (!reduced) setInterval(() => { if (!document.hidden) setFlaps(st, words[++i % words.length]); }, 3200);
  logEvent('game_nogl');
} else boot();

// ---------------------------------------------------------------- загрузка
async function boot() {
  const bytes = { kirill: [0, 868e3], park: [0, 244e3], items: [0, 35e3] };
  let js = 0;
  const paint = () => {
    const b = Object.values(bytes);
    const p = Math.min(1, 0.2 * js + 0.8 * (b.reduce((s, [l]) => s + l, 0) / b.reduce((s, [, t]) => s + t, 0)));
    $('loadBar').style.setProperty('--p', p.toFixed(3));
    $('loadPct').textContent = `${Math.round(p * 100)} %`;
    if (!reduced) { $('arriveTrain').style.setProperty('--off', (1 - p).toFixed(3)); $('arriveBeam').style.setProperty('--off', (1 - p).toFixed(3)); }
  };
  if (reduced) { $('arriveTrain').style.setProperty('--off', 0); $('arriveBeam').style.setProperty('--off', 0); }
  const track = (k) => (e) => { bytes[k] = [e.loaded, e.lengthComputable && e.total ? e.total : Math.max(bytes[k][1], e.loaded)]; paint(); };
  paint();
  const seedP = Promise.race([daySeed(), new Promise((r) => setTimeout(() => r({ seed: localSeed(), online: false }), 3000))]);
  let mods, assets;
  try {
    mods = await Promise.all([import('./runner.js'), import('./kit.js'), import('./hero.js'), import('./input.js')]);
    js = 1; paint();
    const [, kit, hero] = mods;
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

// ---------------------------------------------------------------- игра
function start({ Runner, fmtDelta, bindInput, park, items, heroes, seed }) {
  const canvas = $('c');
  const runner = new Runner({ canvas, park, items, heroes, reduced });
  window.__zkGame = { runner, hooks }; // для S5 и автотестов
  runner.reset(seed);
  let warm = false; // до кінця прогріву сцена не малюється: вона під екраном завантаження, а малювання чекало б шейдери синхронно
  const warmed = runner.warm().then(() => { warm = true; });
  sfx.prepare();
  let runSeed = seed, firstRun = true, lastResult = null;

  // --- HUD
  const kgEl = $('kg'), lostEl = $('lost'), weightEl = kgEl.closest('.weight');
  setFlaps(kgEl, fmtKg(190), { animate: false });
  const stops = $('routeStops');
  stops.innerHTML = STATIONS.map(({ name, at }) => `<span style="left:${(at / FINISH) * 100}%">${name}</span>`).join('');
  const stopEls = [...stops.children];
  let railW = 0;
  const measure = () => { railW = $('routeTrain').parentElement.clientWidth; };
  measure();
  addEventListener('resize', () => { runner.resize(); measure(); });

  runner.on('weight', ({ kg, delta }) => {
    const text = fmtKg(kg);
    setFlaps(kgEl, text, { animate: !!delta && !reduced, label: `${text} кг` });
    const lost = 190 - kg;
    lostEl.textContent = lost >= 0 ? `скинув ${fmtKg(lost)} кг` : `набрав ${fmtKg(-lost)} кг`;
    lostEl.toggleAttribute('data-bad', lost < 0);
    if (delta) { weightEl.dataset.pulse = delta < 0 ? 'good' : 'bad'; clearTimeout(weightEl._t); weightEl._t = setTimeout(() => delete weightEl.dataset.pulse, 650); }
  });
  let lastNext = '';
  runner.on('progress', ({ d }) => {
    const f = Math.min(1, d / FINISH);
    $('routeTrain').style.transform = `translateX(${f * railW}px)`;
    $('routeDone').style.transform = `scaleX(${f.toFixed(4)})`;
    const nextI = STATIONS.findIndex(({ at }) => at > d);
    stopEls.forEach((s, i) => s.toggleAttribute('data-on', STATIONS[i].at <= d));
    const txt = nextI < 0 ? 'Кінцева' : `До ${STATIONS[nextI].gen} ${nf.format(Math.max(0, Math.ceil((STATIONS[nextI].at - d) / 10) * 10))} м`;
    if (txt !== lastNext) { $('routeNext').textContent = txt; lastNext = txt; }
  });
  const pips = [...document.querySelectorAll('.coach__pips i')];
  let coachKey = '';
  runner.on('coach', ({ gap }) => {
    // пишем в DOM только когда что-то поменялось: событие летит каждый кадр
    const n = gap < 17 ? Math.ceil(((17 - gap) / 16) * 5) : 0;
    const v = (Math.round(Math.max(0, Math.min(1, (9 - gap) / 7)) * 20) / 20).toFixed(2);
    const torch = (Math.round(Math.max(0, Math.min(1, (15 - gap) / 10)) * 20) / 20).toFixed(2); // ліхтарик тренера світить у спину
    const key = `${n}|${gap < 6}|${v}|${torch}`;
    if (key === coachKey) return;
    coachKey = key;
    pips.forEach((p, i) => p.toggleAttribute('data-on', i < n));
    $('coach').toggleAttribute('data-danger', gap < 6);
    $('vignette').style.opacity = v;
    $('torch').style.opacity = torch; $('torch').style.visibility = torch === '0.00' ? 'hidden' : 'visible'; // прихований шар не композитується
  });
  const powers = {};
  runner.on('power', ({ kind, left }) => {
    let el = powers[kind];
    if (left <= 0) { el?.remove(); delete powers[kind]; return; }
    if (!el) {
      el = powers[kind] = document.createElement('div'); el.className = 'power';
      el.innerHTML = `<i class="power__ring"></i><span>${kind === 'boost' ? '«Тарпан»' : 'Кросівки'}</span>`;
      $('powers').append(el);
    }
    el.style.setProperty('--p', left.toFixed(3));
  });
  runner.on('boost', ({ on }) => $('speedlines').toggleAttribute('data-on', on && !reduced));
  runner.on('saved', () => popup({ text: 'Кросівки врятували!', kind: 'power' }));
  runner.on('popup', popup);
  runner.on('shout', ({ text }) => shout(text));
  runner.on('station', ({ name }) => station(name));
  runner.on('pause', (v) => {
    if (v) { show('pause'); sfx.rumble(0); }
    else if (openScreen === 'pause') { show(null); }
  });
  runner.on('end', (result) => onEnd(result));

  // всплывающие «−0,6 кг» над Кириллом
  const pv = runner.tmpV.clone();
  function screenOf(obj, dy) {
    pv.copy(obj.position); pv.y += dy; pv.project(runner.camera);
    return { x: (pv.x * 0.5 + 0.5) * innerWidth, y: (-pv.y * 0.5 + 0.5) * innerHeight, behind: pv.z > 1 };
  }
  function popup({ text, kind, label, kg }) {
    const box = $('popups');
    // серія однакових (вода підряд у бусті) — один напис, що росте: «−0,9 кг ×3», а не каша з трьох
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
    const stack = [...box.children].filter((c) => c.getAnimations().some((a) => a.currentTime < 300)).length; // свежие — выше, не в кашу
    const x = s.x + (stack % 2 ? 46 : -46) * Math.min(stack, 1);
    el.style.left = `${x}px`; el.style.top = `${s.y - stack * 34}px`;
    box.append(el);
    el.animate(reduced
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }]
      : [{ transform: 'translate(-50%,-80%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-110%) scale(1.08)', opacity: 1, offset: 0.18 },
        { transform: 'translate(-50%,-180%) scale(1)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%,-230%) scale(.96)', opacity: 0 }],
    { duration: 950, easing: 'cubic-bezier(.16,1,.3,1)' }).finished.then(() => el.remove(), () => el.remove());
  }
  let bubbleT = 0;
  function shout(text) {
    const b = $('bubble');
    b.textContent = text; b.toggleAttribute('data-red', text === 'СПІЙМАВ!');
    b.hidden = false; bubbleT = 1.5;
    if (!reduced) b.animate([{ scale: '.4', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.34,1.56,.64,1)' }); // scale окремо: transform тримає позицію
  }
  function followBubble(dt) {
    const b = $('bubble');
    if (b.hidden) return;
    bubbleT -= dt;
    if (bubbleT <= 0 && runner.state === 'run') { b.hidden = true; return; }
    const coach = runner.coach.object;
    let s = coach.visible ? screenOf(coach, 2.25) : null;
    if (!s || s.behind || s.y > innerHeight - 40) s = { x: innerWidth / 2, y: innerHeight - 40 };
    // transform, а не left/top: без перерахунку розкладки щокадру
    b.style.transform = `translate(${Math.min(innerWidth - 90, Math.max(90, s.x)).toFixed(1)}px, ${Math.max(140, s.y).toFixed(1)}px) translate(-50%, -100%)`;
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
    }, 2600);
  }

  // --- ввод
  bindInput($('stage'), (a) => {
    if (openScreen === 'start' && a === 'jump') return; // стрелка вверх на билете не стартует случайно
    runner.action(a);
  });
  $('pauseBtn').addEventListener('click', () => runner.pause(true));
  $('resume').addEventListener('click', () => runner.pause(false));
  $('restart').addEventListener('click', () => { runner.pause(false); again(); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && openScreen === 'pause') { e.preventDefault(); runner.pause(false); }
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
    followBubble(Math.min(dt, 0.05));
  });

  // --- старт
  fillTicket(runSeed);
  // убираем загрузку: поезд доезжает, табло — на месте
  Promise.all([warmed, new Promise((r) => setTimeout(r, reduced ? 100 : 650))]).then(() => {
    $('loader').setAttribute('data-out', ''); $('loader').setAttribute('aria-busy', 'false');
    show('start');
  });

  async function go(first) {
    // старт камери — лише коли звук уже запущений: інакше відкриття аудіопристрою смикає перший обліт
    await Promise.race([sfx.firstTouch(), new Promise((r) => setTimeout(r, 700))]); paintSound();
    if (localSeed() !== runSeed && navigator.onLine) { // ночь прошла — новая трасса
      const s = await Promise.race([daySeed(), new Promise((r) => setTimeout(() => r({ seed: runSeed }), 2000))]);
      if (s.seed !== runSeed) { runSeed = s.seed; runner.reset(runSeed); }
    }
    show(null);
    if (hooks.beforeRun) {
      $('hud').hidden = true;
      const ctx = { runner, scene: runner.scene, camera: runner.camera, renderer: runner.renderer, startKg: 190, firstRun: first };
      try { await hooks.beforeRun(ctx); } catch (e) { console.error('beforeRun', e); }
      if (ctx.startKg !== 190) runner.kg = runner.shownKg = Math.max(90, Math.min(250, ctx.startKg));
    }
    $('hud').hidden = false; measure();
    runner.start();
    firstRun = false;
    logEvent('game_start');
  }
  $('go').addEventListener('pointerdown', () => sfx.firstTouch(), { once: true }); // палець ще на кнопці — пристрій уже відкривається
  $('go').addEventListener('click', () => go(firstRun));

  function again() {
    $('end').hidden = true;
    runner.reset(runSeed);
    resetHud();
    go(false);
  }
  $('again').addEventListener('click', again);

  function resetHud() {
    Object.values(powers).forEach((p) => p.remove()); for (const k in powers) delete powers[k];
    $('speedlines').removeAttribute('data-on'); $('vignette').style.opacity = 0; $('torch').style.opacity = 0; $('torch').style.visibility = 'hidden'; coachKey = ''; $('bubble').hidden = true;
    setFlaps(kgEl, fmtKg(190), { animate: false }); lostEl.textContent = 'скинув 0,0 кг'; lostEl.removeAttribute('data-bad');
  }

  async function onEnd(result) {
    lastResult = result;
    logEvent('game_finish');
    if (result.reason === 'finish' && hooks.finale) {
      $('hud').hidden = true;
      try { await hooks.finale(result, { runner, scene: runner.scene, camera: runner.camera, renderer: runner.renderer }); } catch (e) { console.error('finale', e); }
    }
    const finish = result.reason === 'finish';
    const end = $('end');
    end.toggleAttribute('data-finish', finish);
    $('endLabel').textContent = finish ? 'Кінцева · Нове життя' : 'Кінець рейсу';
    $('end-title').textContent = finish ? 'Нове життя!' : 'Спіймав!';
    $('endText').textContent = finish
      ? 'Добіг до кінцевої! Фінал у кабіні «Тарпана» — вже скоро.'
      : result.reason === 'crash'
        ? (result.stats.bumps > 2 ? 'Вагони сьогодні якісь широкі. Тренер тут як тут.' : 'Не вписався в колію — і тренер тут як тут.')
        : 'Хот-доги тягнуть назад. Тренер наздогнав.';
    const gained = result.weight > 190;
    const kgEl2 = $('endKg');
    kgEl2.textContent = gained ? `+${fmtKg(result.weight - 190)} кг` : `−${fmtKg(result.kg)} кг`;
    kgEl2.toggleAttribute('data-bad', gained);
    const st = STATIONS[result.station];
    $('endMeta').textContent = `190 → ${fmtKg(result.weight)} кг · ${nf.format(result.distance)} м · ${result.station === 0 ? 'ще в Лозовій' : finish ? 'кінцева' : `добіг до ${st.gen}`}`;
    const fresh = saveBest(runSeed, result);
    // рекорд
    const form = $('record'), msg = $('recordMsg'), input = $('nick'), btn = $('recordBtn');
    form.hidden = false; btn.hidden = false; btn.disabled = false; input.disabled = false; input.removeAttribute('aria-invalid');
    input.value = nick.get();
    msg.removeAttribute('data-tone');
    if (result.durationMs < 5000) { form.hidden = true; }
    else msg.textContent = fresh && result.kg > 0 ? 'Твій кращий забіг сьогодні!' : '';
    show('end');
    hooks.result.forEach((f) => { try { f(result); } catch (e) { console.error(e); } });
  }

  $('record').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('nick'), msg = $('recordMsg'), btn = $('recordBtn');
    const name = input.value.trim().replace(/\s+/g, ' ');
    const say = (text, tone) => { msg.textContent = text; if (tone) msg.dataset.tone = tone; else msg.removeAttribute('data-tone'); };
    if (!name) { input.setAttribute('aria-invalid', 'true'); say(NICK_ERRORS.nick_empty, 'err'); input.focus(); return; }
    if (!lastResult) return;
    btn.disabled = true; btn.setAttribute('data-loading', ''); say('Компостуємо квиток…');
    try {
      const r = await submitRecord(lastResult, name);
      nick.set(r.nick || name);
      say(`Записано! №${r.rankDay} за сьогодні й №${r.rankWeek} за тиждень.`, 'ok');
      btn.hidden = true; input.disabled = true;
      hooks.result.forEach((f) => { try { f({ ...lastResult, record: r }); } catch { /* S5 */ } });
    } catch (err) {
      const code = err.code;
      btn.disabled = false;
      if (code in NICK_ERRORS) { input.setAttribute('aria-invalid', 'true'); say(NICK_ERRORS[code], 'err'); input.focus(); }
      else if (code === 'queued') { nick.set(name); say('Немає мережі — рекорд у черзі, надішлемо сам.', 'ok'); btn.hidden = true; }
      else say({
        implausible: 'Цей забіг не схожий на справжній — рекорд не прийнято.', bad_values: 'Цей забіг не схожий на справжній — рекорд не прийнято.',
        bad_seed: 'Рейс дня вже змінився — цей забіг не зарахуємо.', too_fast: 'Зачекай кілька секунд і спробуй ще.',
        rate_limited: 'На сьогодні рекордів досить — повертайся завтра.',
      }[code] || 'Щось пішло не так. Спробуй ще раз.', 'err');
    } finally { btn.removeAttribute('data-loading'); }
  });
  $('nick').addEventListener('input', (e) => e.target.removeAttribute('aria-invalid'));

  async function fillTicket(s) {
    const date = String(s);
    $('seedLabel').textContent = `${date.slice(6, 8)}.${date.slice(4, 6)} · № ${date.slice(4)}`;
    const b = bestToday(s);
    if (b && b.kg > 0) { $('best').hidden = false; $('best').innerHTML = `Твій кращий сьогодні: <b>−${fmtKg(b.kg)} кг</b>`; }
    controls();
    const L = await dayLeader();
    const el = $('leader');
    if (!L) return;
    if (!L.leader) { el.textContent = 'Сьогодні ще ніхто не біг. Будь першим!'; return; }
    el.textContent = 'Лідер дня: ';
    const n = document.createElement('b'); n.textContent = `${L.leader.nick} · −${fmtKg(L.leader.kg)} кг`;
    n.style.color = 'var(--ink-100)'; n.title = L.leader.nick;
    el.append(n);
  }
  function controls() {
    const arrow = (d) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const items = touch
      ? [[arrow('<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>'), 'Свайп — колія'], [arrow('<path d="M12 20V4M7 9l5-5 5 5"/>'), 'Вгору — стрибок'],
        [arrow('<path d="M12 4v16M7 15l5 5 5-5"/>'), 'Вниз — підкат'], [arrow('<path d="M9 6v12M15 6v12"/>'), 'Пауза — вгорі']]
      : [['<kbd>←</kbd>', '<kbd>→</kbd> або A D'], ['<kbd>↑</kbd>', 'стрибок, W'], ['<kbd>↓</kbd>', 'підкат, S'], ['<kbd>Esc</kbd>', 'пауза']];
    $('controls').innerHTML = items.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join('');
  }
}
