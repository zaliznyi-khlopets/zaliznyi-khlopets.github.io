// Генератор студійного саунд-дизайну для промо-ролика (22,50 с, 44100 Гц stereo WAV):
//   1) public/audio/sfx.wav  — чисті трейлерні SFX під музику в TikTok / Reels
//   2) public/audio/full.wav — SFX + сучасний електронний біт 130 BPM з драматичною паузою на GTA «СПІЙМАВ!»
import { writeFileSync, mkdirSync } from 'node:fs';

const SR = 44100;
const DUR = 22.5;
const N = Math.floor(SR * DUR);
mkdirSync('public/audio', { recursive: true });

const makeBuffers = () => ({ L: new Float32Array(N), R: new Float32Array(N) });
function addSample(buf, i, l, r = l) {
  if (i < 0 || i >= N) return;
  buf.L[i] += l; buf.R[i] += r;
}

function addTone(buf, t0, dur, f0, f1, amp, type = 'sine', pan = 0, attack = 0.008, decayPow = 1.8) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
  const gl = amp * (1 - Math.max(0, pan) * 0.45), gr = amp * (1 + Math.min(0, pan) * 0.45);
  let phase = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    const f = f0 * Math.pow(f1 / f0, u);
    phase += (2 * Math.PI * f) / SR;
    const raw = type === 'tri' ? (2 / Math.PI) * Math.asin(Math.sin(phase))
      : type === 'saw' ? ((phase / Math.PI) % 2) - 1
      : type === 'sq' ? (Math.sin(phase) >= 0 ? 1 : -1)
      : Math.sin(phase);
    const env = Math.min(1, k / (SR * attack)) * Math.pow(1 - u, decayPow);
    addSample(buf, s0 + k, raw * env * gl, raw * env * gr);
  }
}

let seed = 4201;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function addNoise(buf, t0, dur, amp, lp = 0.25, hp = 0.0, pan = 0, rev = false) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
  const gl = amp * (1 - Math.max(0, pan) * 0.4), gr = amp * (1 + Math.min(0, pan) * 0.4);
  let y = 0, prevX = 0, prevY = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    y += lp * (rnd() - y);
    let out = y;
    if (hp > 0) { prevY = hp * (prevY + out - prevX); prevX = out; out = prevY; }
    const env = rev ? Math.pow(u, 2.2) * Math.min(1, (1 - u) * 18) : Math.min(1, k / (SR * 0.005)) * Math.pow(1 - u, 1.55);
    addSample(buf, s0 + k, out * env * gl, out * env * gr);
  }
}

function addBraam(buf, t0, fBase = 55, dur = 1.2) {
  addTone(buf, t0, dur * 0.65, fBase * 2.1, fBase * 0.55, 0.46, 'sine', 0, 0.01, 1.4);
  for (const [mult, pan, amp] of [[1, -0.35, 0.14], [1.006, 0.35, 0.14], [2, 0, 0.09]]) {
    const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
    let ph = 0, lp = 0;
    for (let k = 0; k < len; k++) {
      const u = k / len;
      ph += (2 * Math.PI * fBase * mult) / SR;
      const saw = ((ph / Math.PI) % 2) - 1;
      lp += 0.08 * (saw - lp);
      const env = Math.min(1, k / (SR * 0.035)) * Math.pow(1 - u, 1.6);
      addSample(buf, s0 + k, lp * env * amp * (1 - Math.max(0, pan) * 0.4), lp * env * amp * (1 + Math.min(0, pan) * 0.4));
    }
  }
}

function addWhistle(buf, t0) {
  for (let r = 0; r < 2; r++) {
    const s0 = Math.floor((t0 + r * 0.25) * SR), len = Math.floor(0.22 * SR);
    let ph = 0;
    for (let k = 0; k < len; k++) {
      const u = k / len;
      const f = 2740 + Math.sin((2 * Math.PI * 36 * k) / SR) * 145;
      ph += (2 * Math.PI * f) / SR;
      const env = Math.min(1, k / (SR * 0.012)) * Math.pow(1 - u, 1.4);
      addSample(buf, s0 + k, Math.sin(ph) * env * 0.15, Math.sin(ph) * env * 0.15);
    }
  }
}

function addHorn(buf, t0) {
  for (const [hz, pan] of [[311, -0.28], [370, 0], [466, 0.28]]) {
    const s0 = Math.floor(t0 * SR), len = Math.floor(1.0 * SR);
    let ph = 0, lp = 0;
    for (let k = 0; k < len; k++) {
      const u = k / len;
      ph += (2 * Math.PI * hz) / SR;
      const saw = ((ph / Math.PI) % 2) - 1;
      lp += 0.15 * (saw - lp);
      const env = Math.min(1, k / (SR * 0.04)) * Math.min(1, (1 - u) * 3.8);
      addSample(buf, s0 + k, lp * env * 0.095 * (1 - Math.max(0, pan) * 0.4), lp * env * 0.095 * (1 + Math.min(0, pan) * 0.4));
    }
  }
}

function addFlapClick(buf, t0, pan = 0) {
  addNoise(buf, t0, 0.030, 0.22, 0.36, 0.82, pan);
  addTone(buf, t0, 0.022, 1900, 920, 0.08, 'tri', pan);
}

function addGtaBoom(buf, t0) {
  addTone(buf, t0, 0.72, 118, 32, 0.56, 'sine', 0, 0.005, 1.3);
  addNoise(buf, t0, 0.38, 0.36, 0.22, 0.0);
  const boomAt = t0 + 0.43; // кадр 391: вліт плашки «СПІЙМАВ!»
  addTone(buf, boomAt, 0.85, 86, 28, 0.52, 'sine', 0, 0.006, 1.2);
  addBraam(buf, boomAt, 73.42, 1.55); // D2 dark brass chord
  addTone(buf, boomAt, 1.45, 110.0, 108.5, 0.12, 'tri', -0.25, 0.04, 1.4);
  addTone(buf, boomAt, 1.45, 146.83, 145.0, 0.11, 'tri', 0.25, 0.04, 1.4);
}

function populateSfx(buf) {
  // 0.00–2.53s: Cold Open · таймкод + клік ліхтарика + тривожний райзер
  addTone(buf, 0.12, 0.05, 1400, 1400, 0.11, 'sine', -0.2);
  addTone(buf, 0.45, 0.05, 1400, 1400, 0.10, 'sine', 0.2);
  addNoise(buf, 1.65, 0.88, 0.26, 0.45, 0.7, 0, true);
  addTone(buf, 1.85, 0.045, 1650, 780, 0.20, 'sq');
  addNoise(buf, 1.85, 0.06, 0.18, 0.55, 0.8);

  // 2.53s (f=76): Вбігання тренера + свисток + Тарпан на 2-й колії
  addBraam(buf, 2.53, 55, 1.15);
  addWhistle(buf, 2.55);
  addHorn(buf, 3.95);
  addNoise(buf, 4.82, 0.32, 0.28, 0.48, 0.65, 0, true);

  // 5.13s (f=154): Фронтальний забіг + швидкі флепи табло 190→150 + дзинь
  addTone(buf, 5.13, 0.35, 130, 42, 0.38, 'sine');
  for (let i = 0; i < 16; i++) addFlapClick(buf, 5.34 + i * 0.068, (i % 2 ? 0.2 : -0.2));
  addTone(buf, 6.52, 0.55, 660, 660, 0.16, 'sine', -0.2);
  addTone(buf, 6.66, 0.75, 880, 880, 0.18, 'sine', 0.2);
  addNoise(buf, 8.08, 0.32, 0.26, 0.45, 0.65, 0, true);

  // 8.40s (f=252) & 10.53s (f=316): Морф тіла + гіпершвидкість на «Тарпані»
  addTone(buf, 8.40, 0.38, 135, 45, 0.36, 'sine');
  [523, 659, 784, 1046].forEach((f, i) => addTone(buf, 8.85 + i * 0.09, 0.26, f, f * 1.01, 0.11, 'tri', (i % 2 ? 0.25 : -0.25)));
  addNoise(buf, 10.22, 0.31, 0.28, 0.52, 0.7, 0, true);
  addBraam(buf, 10.53, 65.41, 0.95);
  addHorn(buf, 10.58);
  addNoise(buf, 10.62, 0.75, 0.16, 0.75, 0.88, 0.15);

  // 12.60s (f=378): GTA «СПІЙМАВ!»
  addWhistle(buf, 12.58);
  addGtaBoom(buf, 12.60);

  // 15.27s (f=458): Живий сайт + тікет прогнозу
  addNoise(buf, 15.02, 0.25, 0.24, 0.48, 0.65, 0, true);
  addTone(buf, 15.27, 0.32, 130, 44, 0.38, 'sine');
  for (let i = 0; i < 10; i++) addFlapClick(buf, 15.85 + i * 0.105);
  addTone(buf, 17.05, 0.65, 660, 660, 0.15, 'sine');
  addTone(buf, 17.19, 0.85, 880, 880, 0.16, 'sine');

  // 18.67s (f=560): Фінальний CTA-пейофф
  addNoise(buf, 18.35, 0.32, 0.28, 0.5, 0.6, 0, true);
  addBraam(buf, 18.67, 55, 1.35);
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => addTone(buf, 18.88 + i * 0.085, 0.75, f, f, 0.10, 'tri', (i - 2) * 0.12));
}

function addMusic(buf) {
  const bpm = 130;
  const beat = 60 / bpm; // ~0.4615s
  const bassNotes = [55.0, 55.0, 65.41, 73.42, 55.0, 55.0, 82.41, 73.42]; // A1, C2, D2, E2
  const totalBeats = Math.floor(DUR / beat);
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beat;
    if (t < 2.50 || (t >= 12.50 && t < 15.22)) continue; // чистий хук і тиша під GTA «СПІЙМАВ!»
    const masterEnv = Math.min(1, (t - 2.5) / 0.4) * Math.min(1, (DUR - t) / 1.15);
    // Кік на кожну долю
    addTone(buf, t, 0.20, 145, 42, 0.34 * masterEnv, 'sine', 0, 0.004, 1.9);
    // Клеп/снер на 2 і 4 долі
    if (b % 2 === 1) {
      addNoise(buf, t, 0.14, 0.22 * masterEnv, 0.55, 0.72, -0.1);
      addNoise(buf, t + 0.006, 0.15, 0.20 * masterEnv, 0.55, 0.72, 0.1);
      addTone(buf, t, 0.09, 210, 125, 0.14 * masterEnv, 'tri');
    }
    // 1/16 хет-грув
    for (let s = 0; s < 4; s++) {
      if (s === 0) continue;
      addNoise(buf, t + s * beat * 0.25, 0.036, (s === 2 ? 0.10 : 0.055) * masterEnv, 0.75, 0.9, (s % 2 ? -0.25 : 0.25));
    }
    // Качовий октавний бас на 1/8
    const f = bassNotes[b % bassNotes.length];
    addTone(buf, t + beat * 0.25, beat * 0.24, f, f, 0.15 * masterEnv, 'saw');
    addTone(buf, t + beat * 0.5, beat * 0.24, f * 2, f * 2, 0.11 * masterEnv, 'tri');
    addTone(buf, t + beat * 0.75, beat * 0.22, f, f, 0.16 * masterEnv, 'saw');
  }
}

function writeWav(path, buf) {
  const dataBytes = N * 4;
  const out = Buffer.alloc(44 + dataBytes);
  out.write('RIFF', 0); out.writeUInt32LE(36 + dataBytes, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
  out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < N; i++) {
    const l = Math.max(-1, Math.min(1, Math.tanh(buf.L[i] * 0.92)));
    const r = Math.max(-1, Math.min(1, Math.tanh(buf.R[i] * 0.92)));
    out.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    out.writeInt16LE(Math.round(r * 32767), 44 + i * 4 + 2);
  }
  writeFileSync(path, out);
  console.log('wrote', path, Math.round(out.length / 1024), 'KB');
}

const sfxBuf = makeBuffers();
populateSfx(sfxBuf);
writeWav('public/audio/sfx.wav', sfxBuf);

const fullBuf = makeBuffers();
populateSfx(fullBuf);
addMusic(fullBuf);
writeWav('public/audio/full.wav', fullBuf);
