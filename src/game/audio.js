// Звук игры синтезом WebAudio (0 КБ файлов). Состояние звука общее с сайтом: localStorage 'zk:sound'.
// В игре звук включается на первом касании «Біжимо», если человек сам его не выключал ('0').
const KEY = 'zk:sound';
let ctx = null, master = null, noise = null, rumble = null, rumbleGain = null;
let enabled = false, warmed = false;
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (v) => { try { localStorage.setItem(KEY, v); } catch { /* приватный режим */ } };

function ensure(wake = true) {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
    const len = ctx.sampleRate * 1.5;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  if (wake && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function tone(type, f0, f1, dur, vol, at = 0) {
  if (!on()) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(g, t, 0.01, vol, dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function hiss(f0, f1, dur, vol, q = 1.2, type = 'bandpass', at = 0) {
  if (!on()) return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = noise; s.playbackRate.value = 1;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(g, t, 0.008, vol, dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
const on = () => enabled && ctx && ctx.state === 'running';

export const sfx = {
  get enabled() { return enabled; },
  /** На первом жесте: включить, если человек не выключал звук сам. */
  /** Під завантаженням: створити контекст заздалегідь (на Windows це до секунди), грати почне лише після жесту. */
  prepare() { if (read() !== '0') ensure(false); },
  /** Резолвиться, коли звук справді пішов (відкриття аудіопристрою займає до 0,3 с і смикає кадри — краще перечекати на нерухомому екрані). */
  firstTouch() {
    if (read() === '0') return Promise.resolve();
    enabled = true; const c = ensure();
    if (!c || warmed) return Promise.resolve();
    // беззвучна нота одразу після resume: вивід стартує зараз, на нерухомому екрані, а не на першому свистку посеред обльоту
    return c.resume().catch(() => {}).then(() => {
      warmed = true; tone('sine', 440, 440, 0.15, 0.0001); hiss(800, 800, 0.15, 0.0001);
      // чекаємо, поки годинник аудіо реально піде (пристрій відкрито), але не довше 0,6 с
      const t0 = c.currentTime, start = performance.now();
      return new Promise((r) => { const tick = () => (c.currentTime - t0 > 0.06 || performance.now() - start > 600 ? r() : setTimeout(tick, 16)); tick(); });
    });
  },
  set(v) { enabled = v; write(v ? '1' : '0'); if (v) ensure(); if (!v) this.rumble(0); },
  suspend() { ctx?.suspend(); },
  resume() { if (enabled) ensure(); },
  jump() { hiss(500, 2200, 0.22, 0.18); tone('sine', 300, 520, 0.16, 0.05); },
  slide() { hiss(1800, 300, 0.32, 0.16, 0.8); },
  lane() { hiss(2600, 1400, 0.07, 0.07, 2); },
  whoosh() { hiss(3200, 700, 0.22, 0.22, 1.4); tone('sine', 1046, 1568, 0.14, 0.1, 0.03); },
  good(mult = 1) { const k = 1 + (mult - 1) * 0.12; tone('sine', 880 * k, 880 * k, 0.12, 0.12); tone('sine', 1320 * k, 1320 * k, 0.22, 0.1, 0.07); }, // вище з комбо
  /** Новий рівень комбо: коротке арпеджіо, вище з кожним рівнем. */
  comboUp(mult) { const b = 523 * (1 + (mult - 1) * 0.25); [1, 1.25, 1.5, 2].forEach((m, i) => tone('triangle', b * m, b * m, 0.16, 0.08, i * 0.05)); },
  /** Приземлення: глухий удар, сила 0..1. */
  land(k) { tone('sine', 140, 60, 0.12, 0.12 * k + 0.04); hiss(700, 200, 0.09, 0.06 * k, 0.8, 'lowpass'); },
  /** Стрілка перевела: металевий клац. */
  clank() { tone('square', 1900, 1400, 0.05, 0.04); tone('triangle', 620, 480, 0.18, 0.08, 0.02); hiss(4000, 2500, 0.06, 0.06, 3); },
  bad() { tone('square', 240, 120, 0.28, 0.06); tone('sine', 160, 90, 0.3, 0.14); },
  power() { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.18, 0.09, i * 0.06)); },
  bump() { hiss(900, 200, 0.18, 0.25, 0.7, 'lowpass'); tone('sine', 120, 60, 0.2, 0.3); },
  crash() { hiss(1200, 80, 0.6, 0.4, 0.6, 'lowpass'); tone('sine', 90, 40, 0.5, 0.45); tone('square', 70, 50, 0.3, 0.05); },
  whistle() { // свисток тренера: две трели
    if (!on()) return;
    for (let k = 0; k < 2; k++) {
      const t = ctx.currentTime + k * 0.32;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 2750;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 34; const lg = ctx.createGain(); lg.gain.value = 140; lfo.connect(lg).connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2900; f.Q.value = 3;
      const g = ctx.createGain(); env(g, t, 0.02, 0.06, 0.26);
      o.connect(f).connect(g).connect(master); o.start(t); lfo.start(t); o.stop(t + 0.32); lfo.stop(t + 0.32);
    }
  },
  horn() { // гудок «Тарпана»: аккорд из пил через низкие частоты
    if (!on()) return;
    const t = ctx.currentTime;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400; f.connect(master);
    for (const hz of [311, 370, 466]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.06);
      g.gain.setValueAtTime(0.05, t + 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
      o.connect(g).connect(f); o.start(t); o.stop(t + 1.1);
    }
  },
  chime() { [660, 880].forEach((hz, i) => tone('sine', hz, hz, 0.9, 0.11, i * 0.16)); },
  torch() { tone('square', 1400, 900, 0.035, 0.08); hiss(3800, 2200, 0.03, 0.07, 2.2); },
  tick() { tone('triangle', 980, 740, 0.045, 0.07); },
  caught() { [523, 440, 349, 262].forEach((f, i) => tone('triangle', f, f * 0.98, 0.26, 0.09, i * 0.14)); },
  /** Важкий GTA-удар при «СПІЙМАВ!» / «ВРІЗАВСЯ!»: саб-бас, металевий хлюст і низький акорд на другий такт. */
  busted(kind = 'coach') {
    if (!on()) return;
    tone('sine', 118, 34, 0.65, 0.50, 0);
    hiss(680, 75, 0.38, 0.34, 0.7, 'lowpass', 0);
    hiss(3500, 900, 0.08, 0.12, 2.0, 'bandpass', 0);
    tone('sine', 84, 30, 0.60, 0.40, 0.42);
    const t0 = ctx.currentTime + 0.42;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; f.connect(master);
    const notes = kind === 'coach' ? [73.42, 110.0, 146.83] : [65.41, 98.0, 130.81];
    for (const hz of notes) {
      for (const type of ['sawtooth', 'triangle']) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(hz, t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.055, t0 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.38);
        o.connect(g).connect(f); o.start(t0); o.stop(t0 + 1.42);
      }
    }
  },
  finish() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone('triangle', f, f, 0.4, 0.08, i * 0.1)); },
  parry() { if (!on()) return; tone('triangle', 880, 1760, 0.14, 0.16); tone('sine', 1320, 2093, 0.18, 0.12, 0.04); hiss(4200, 1800, 0.11, 0.14, 2.2); },
  bossHit() { if (!on()) return; tone('sawtooth', 190, 75, 0.18, 0.14); tone('sine', 110, 48, 0.22, 0.24); hiss(1200, 240, 0.15, 0.18, 0.9, 'lowpass'); },
  bossKo() { if (!on()) return; tone('sine', 140, 42, 0.45, 0.35); [523, 659, 784, 1046, 1568].forEach((f, i) => tone('triangle', f, f, 0.28, 0.1, i * 0.065)); },
  ironMode() { if (!on()) return; tone('sawtooth', 165, 330, 0.36, 0.12); [220, 330, 440, 660].forEach((f, i) => tone('triangle', f, f * 1.12, 0.26, 0.09, i * 0.05)); },
  perkPick() { if (!on()) return; [587, 880, 1175].forEach((f, i) => tone('sine', f, f, 0.2, 0.11, i * 0.055)); },
  wind() { if (!on()) return; hiss(1400, 380, 0.55, 0.16, 1.8, 'bandpass'); hiss(900, 260, 0.48, 0.12, 1.2, 'bandpass', 0.14); },
  thunder() { if (!on()) return; hiss(3800, 220, 0.42, 0.34, 0.8, 'lowpass'); tone('sawtooth', 160, 42, 0.48, 0.28); tone('sine', 95, 32, 0.6, 0.34, 0.05); },
  portal() { if (!on()) return; [330, 440, 659, 880, 1318].forEach((f, i) => tone('triangle', f, f * 1.18, 0.34, 0.1, i * 0.055)); hiss(2200, 600, 0.35, 0.14, 1.5, 'bandpass'); },
  shockwave() { if (!on()) return; tone('sine', 220, 48, 0.26, 0.26); hiss(1400, 160, 0.24, 0.22, 0.7, 'lowpass'); },
  gateGood() { if (!on()) return; [659, 988, 1318].forEach((f, i) => tone('triangle', f, f, 0.16, 0.1, i * 0.04)); },
  jingle() { if (!on()) return; [1318, 1568, 2093, 2637].forEach((f, i) => tone(i % 2 ? 'sine' : 'triangle', f, f, 0.24, 0.09, i * 0.045)); hiss(5500, 3200, 0.08, 0.05, 3); },
  gateBad() { if (!on()) return; tone('sawtooth', 180, 95, 0.28, 0.14); tone('square', 130, 82, 0.26, 0.09, 0.05); },
  /** Стук колёс: пара щелчков на каждый «стык». */
  clack() { hiss(3200, 1800, 0.035, 0.05, 2.5); hiss(3000, 1700, 0.035, 0.045, 2.5, 'bandpass', 0.09); },
  /** Гул ветра/рельсов, громкость 0..1 от скорости. */
  rumble(level) {
    if (!on()) { if (rumbleGain) rumbleGain.gain.value = 0; return; }
    if (!rumble) {
      rumble = ctx.createBufferSource(); rumble.buffer = noise; rumble.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
      rumbleGain = ctx.createGain(); rumbleGain.gain.value = 0;
      rumble.connect(f).connect(rumbleGain).connect(master); rumble.start();
    }
    rumbleGain.gain.setTargetAtTime(0.09 * level, ctx.currentTime, 0.3);
  },
};

export const vibrate = (p) => { try { navigator.vibrate?.(p); } catch { /* iOS — нет */ } };
