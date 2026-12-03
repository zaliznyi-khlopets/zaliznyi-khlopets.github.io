// Звук синтезом WebAudio, без файлов. Ничего не играет без жеста пользователя.
const KEY = 'zk:sound';
let ctx = null;
let enabled = localStorage.getItem(KEY) === '1';
let lastClick = 0;
const listeners = new Set();

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function noiseBuffer(c) {
  const len = Math.floor(c.sampleRate * 0.012);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  return buf;
}
let nb = null;

export const sound = {
  get enabled() { return enabled; },
  set(on) {
    enabled = on;
    localStorage.setItem(KEY, on ? '1' : '0');
    if (on) ensure();
    listeners.forEach((f) => f(on));
  },
  onChange(f) { listeners.add(f); },
  // Щелчок флапа: короткий шум через полосовой фильтр
  click() {
    if (!enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - lastClick < 0.018) return; // много плашек сразу — не перегружать
    lastClick = now;
    nb ||= noiseBuffer(ctx);
    const src = ctx.createBufferSource(); src.buffer = nb; src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 1.4;
    const g = ctx.createGain(); g.gain.value = 0.16;
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(now);
  },
  // Вокзальный «дзинь» на подтверждение
  chime() {
    if (!enabled || !ensure()) return;
    const now = ctx.currentTime;
    [660, 880].forEach((hz, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.12, now + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.9);
      o.connect(g).connect(ctx.destination); o.start(now + i * 0.16); o.stop(now + i * 0.16 + 1);
    });
  },
  // Разблокировать контекст на первом жесте, если звук включён
  unlock() { if (enabled) ensure(); },
};

export const vibrate = (p) => { try { navigator.vibrate?.(p); } catch { /* iOS — нет */ } };
