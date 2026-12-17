// Генератор саунд-дизайну для промо-ролика під 11 ефір («Антибонус · Домашній рейс», 22.00 с, 44100 Гц stereo WAV):
//   1) public/audio/ep11-sfx.wav  — чисті трейлерні SFX (під озвучку Кирила або трендовий звук)
//   2) public/audio/ep11-full.wav — SFX + 130 BPM біт із дропом на сцені «З КОЛІЇ — НІ!»
import { writeFileSync, mkdirSync } from 'node:fs';

const SR = 44100;
const DUR = 22.0;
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

let seed = 7319;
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

function addHorn(buf, t0) {
  for (const [hz, pan] of [[311, -0.28], [370, 0], [466, 0.28]]) {
    const s0 = Math.floor(t0 * SR), len = Math.floor(0.95 * SR);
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

function populateSfx(buf) {
  // 0.00–3.47s (Scene 1, 104f): Табло 150 → 145 кг + зелений дзинь + різкий штамп «АНТИБОНУС · ВИБУВ» на кадрі 40 (1.33s)
  for (let i = 0; i < 6; i++) addFlapClick(buf, 0.25 + i * 0.085, (i % 2 ? 0.2 : -0.2));
  addTone(buf, 0.82, 0.42, 660, 660, 0.16, 'sine', -0.2);
  addTone(buf, 0.94, 0.55, 880, 880, 0.18, 'sine', 0.2);
  // Frame 40 (1.33s): Удар гальм + штамп «АНТИБОНУС · ВИБУВ»
  addTone(buf, 1.33, 0.85, 104, 28, 0.56, 'sine', 0, 0.005, 1.25);
  addNoise(buf, 1.33, 0.42, 0.38, 0.25, 0.0);
  addNoise(buf, 1.35, 0.65, 0.18, 0.72, 0.86, 0.15); // скрип металу/гальм
  addBraam(buf, 1.38, 65.41, 1.45);
  addNoise(buf, 2.95, 0.25, 0.24, 0.48, 0.65, 0, true);

  // 3.20s (Scene 2, f=96): Перелом «З ШОУ ЗНЯЛИ. З КОЛІЇ — НІ.» + гудок Тарпана
  addBraam(buf, 3.20, 55, 1.2);
  addHorn(buf, 3.26);
  addNoise(buf, 5.05, 0.28, 0.26, 0.5, 0.65, 0, true);
  addTone(buf, 5.07, 0.35, 130, 42, 0.34, 'sine');

  // 7.07s (Scene 3, f=212): Темний перегін + прогноз 3 січня
  addNoise(buf, 6.75, 0.30, 0.24, 0.45, 0.65, 0, true);
  addTone(buf, 7.07, 0.35, 130, 44, 0.38, 'sine');
  for (let i = 0; i < 8; i++) addFlapClick(buf, 7.45 + i * 0.11);
  addTone(buf, 8.70, 0.65, 587.33, 587.33, 0.14, 'sine');
  addTone(buf, 8.85, 0.80, 880, 880, 0.15, 'sine');

  // 11.53s (Scene 4, f=346): Івент «Народні −5 000 кг»
  addNoise(buf, 11.20, 0.32, 0.26, 0.5, 0.65, 0, true);
  addBraam(buf, 11.53, 55, 1.0);
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => addTone(buf, 12.1 + i * 0.10, 0.28, f, f * 1.01, 0.11, 'tri', (i % 2 ? 0.2 : -0.2)));

  // 16.13s (Scene 5, f=484): Пекшот + байт на коментарі
  addNoise(buf, 15.82, 0.30, 0.28, 0.5, 0.6, 0, true);
  addBraam(buf, 16.13, 55, 1.35);
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => addTone(buf, 16.35 + i * 0.085, 0.75, f, f, 0.10, 'tri', (i - 2) * 0.12));
}

function addMusic(buf) {
  const bpm = 130;
  const beat = 60 / bpm;
  const bassNotes = [55.0, 55.0, 65.41, 73.42, 55.0, 55.0, 82.41, 73.42];
  const totalBeats = Math.floor(DUR / beat);
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beat;
    if (t < 3.18) continue; // чистий саспенс на сцені вильоту, дроп рівно на «З КОЛІЇ — НІ!»
    const masterEnv = Math.min(1, (t - 3.18) / 0.35) * Math.min(1, (DUR - t) / 1.15);
    addTone(buf, t, 0.20, 145, 42, 0.34 * masterEnv, 'sine', 0, 0.004, 1.9);
    if (b % 2 === 1) {
      addNoise(buf, t, 0.14, 0.22 * masterEnv, 0.55, 0.72, -0.1);
      addNoise(buf, t + 0.006, 0.15, 0.20 * masterEnv, 0.55, 0.72, 0.1);
      addTone(buf, t, 0.09, 210, 125, 0.14 * masterEnv, 'tri');
    }
    for (let s = 1; s < 4; s++) {
      addNoise(buf, t + s * beat * 0.25, 0.036, (s === 2 ? 0.10 : 0.055) * masterEnv, 0.75, 0.9, (s % 2 ? -0.25 : 0.25));
    }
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
writeWav('public/audio/ep11-sfx.wav', sfxBuf);

const fullBuf = makeBuffers();
populateSfx(fullBuf);
addMusic(fullBuf);
writeWav('public/audio/ep11-full.wav', fullBuf);
