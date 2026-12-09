// Генератор синхронного аудіо для промо-ролика (22,0 с, 44100 Гц stereo WAV):
//   1) public/audio/sfx.wav  — чисті SFX під трендову музику в TikTok / Reels
//   2) public/audio/full.wav — SFX + драйвовий темний синт-біт 126 BPM для Stories / Telegram
import { writeFileSync, mkdirSync } from 'node:fs';

const SR = 44100;
const DUR = 22.0;
const N = Math.floor(SR * DUR);
mkdirSync('public/audio', { recursive: true });

function makeBuffers() {
  return { L: new Float32Array(N), R: new Float32Array(N) };
}

function addSample(buf, i, l, r = l) {
  if (i < 0 || i >= N) return;
  buf.L[i] += l;
  buf.R[i] += r;
}

// Простий синт-генератор: тон + швидкий спад
function addTone(buf, t0, dur, f0, f1, amp, type = 'sine', pan = 0) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
  const gl = amp * (1 - Math.max(0, pan) * 0.5), gr = amp * (1 + Math.min(0, pan) * 0.5);
  let phase = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    const f = f0 * Math.pow(f1 / f0, u);
    phase += (2 * Math.PI * f) / SR;
    const raw = type === 'tri' ? (2 / Math.PI) * Math.asin(Math.sin(phase))
      : type === 'saw' ? ((phase / Math.PI) % 2) - 1
      : type === 'sq' ? (Math.sin(phase) >= 0 ? 1 : -1)
      : Math.sin(phase);
    const env = Math.min(1, k / (SR * 0.008)) * Math.pow(1 - u, 1.8);
    addSample(buf, s0 + k, raw * env * gl, raw * env * gr);
  }
}

// Шумовий сплеск (клацання флапа, свуш, хет)
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function addNoise(buf, t0, dur, amp, lp = 0.25, hp = 0.0, pan = 0) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
  const gl = amp * (1 - Math.max(0, pan) * 0.4), gr = amp * (1 + Math.min(0, pan) * 0.4);
  let y = 0, prevX = 0, prevY = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    const x = rnd();
    y += lp * (x - y);
    let out = y;
    if (hp > 0) {
      prevY = hp * (prevY + out - prevX);
      prevX = out;
      out = prevY;
    }
    const env = Math.min(1, k / (SR * 0.005)) * Math.pow(1 - u, 1.5);
    addSample(buf, s0 + k, out * env * gl, out * env * gr);
  }
}

function addWhistle(buf, t0) {
  for (let r = 0; r < 2; r++) {
    const s0 = Math.floor((t0 + r * 0.28) * SR), len = Math.floor(0.24 * SR);
    let ph = 0;
    for (let k = 0; k < len; k++) {
      const u = k / len;
      const f = 2720 + Math.sin((2 * Math.PI * 34 * k) / SR) * 140;
      ph += (2 * Math.PI * f) / SR;
      const env = Math.min(1, k / (SR * 0.015)) * Math.pow(1 - u, 1.4);
      addSample(buf, s0 + k, Math.sin(ph) * env * 0.14, Math.sin(ph) * env * 0.14);
    }
  }
}

function addHorn(buf, t0) {
  for (const [hz, pan] of [[311, -0.25], [370, 0], [466, 0.25]]) {
    const s0 = Math.floor(t0 * SR), len = Math.floor(1.05 * SR);
    let ph = 0, lp = 0;
    for (let k = 0; k < len; k++) {
      const u = k / len;
      ph += (2 * Math.PI * hz) / SR;
      const saw = ((ph / Math.PI) % 2) - 1;
      lp += 0.14 * (saw - lp);
      const env = Math.min(1, k / (SR * 0.05)) * Math.min(1, (1 - u) * 4);
      const gl = 0.085 * (1 - Math.max(0, pan) * 0.4), gr = 0.085 * (1 + Math.min(0, pan) * 0.4);
      addSample(buf, s0 + k, lp * env * gl, lp * env * gr);
    }
  }
}

function addFlapClick(buf, t0) {
  addNoise(buf, t0, 0.032, 0.22, 0.35, 0.82);
  addTone(buf, t0, 0.024, 1850, 900, 0.08, 'tri');
}

function populateSfx(buf) {
  // 0:00–0:03.2 Hook: ліхтарик + свисток тренера + штамп «СПАЛИВСЯ!»
  addNoise(buf, 0.05, 0.35, 0.16, 0.12);
  addTone(buf, 0.22, 0.04, 1500, 800, 0.18, 'sq');
  addWhistle(buf, 0.42);
  addTone(buf, 0.85, 0.45, 130, 42, 0.42, 'sine');
  addNoise(buf, 0.85, 0.22, 0.25, 0.18);

  // 0:03.2–0:06.5 Split-flap 190 → 150 + дзинь
  addNoise(buf, 3.15, 0.28, 0.18, 0.22);
  for (let i = 0; i < 16; i++) addFlapClick(buf, 3.35 + i * 0.068);
  addTone(buf, 4.5, 0.55, 660, 660, 0.15, 'sine', -0.15);
  addTone(buf, 4.64, 0.75, 880, 880, 0.16, 'sine', 0.15);

  // 0:06.5–0:13.5 Gameplay montage: свуші, збір броколі, гудок «Тарпана»
  addNoise(buf, 6.45, 0.24, 0.22, 0.25);
  addTone(buf, 7.3, 0.2, 880, 1320, 0.14, 'sine');
  addNoise(buf, 8.6, 0.2, 0.18, 0.28);
  [523, 659, 784, 1046].forEach((f, i) => addTone(buf, 9.1 + i * 0.06, 0.22, f, f, 0.1, 'tri'));
  addHorn(buf, 10.65);

  // 0:13.5–0:17.8 Live site + slider
  addNoise(buf, 13.45, 0.25, 0.2, 0.22);
  for (let i = 0; i < 10; i++) addFlapClick(buf, 14.4 + i * 0.11);
  addTone(buf, 15.9, 0.7, 660, 660, 0.14, 'sine');
  addTone(buf, 16.05, 0.85, 880, 880, 0.15, 'sine');

  // 0:17.8–0:22.0 CTA фінал
  addNoise(buf, 17.75, 0.28, 0.22, 0.2);
  addTone(buf, 17.85, 0.55, 110, 55, 0.3, 'sine');
  [523, 659, 784, 1046, 1318].forEach((f, i) => addTone(buf, 18.2 + i * 0.08, 0.5, f, f, 0.09, 'tri'));
}

function addMusic(buf) {
  const bpm = 126;
  const beat = 60 / bpm; // ~0.476s
  const bassNotes = [55.0, 55.0, 65.41, 73.42, 55.0, 55.0, 82.41, 73.42]; // A1, C2, D2, E2
  const totalBeats = Math.floor(DUR / beat);
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beat;
    const masterEnv = Math.min(1, t / 0.8) * Math.min(1, (DUR - t) / 1.2);
    // Кік на кожну долю (крім перших 0.8 с для чистого хука)
    if (t >= 0.85) addTone(buf, t, 0.18, 125, 42, 0.28 * masterEnv, 'sine');
    // Оф-біт хет
    addNoise(buf, t + beat * 0.5, 0.055, 0.08 * masterEnv, 0.6, 0.9);
    // Пульсуючий бас 1/8
    const f = bassNotes[b % bassNotes.length];
    addTone(buf, t, beat * 0.42, f, f, 0.14 * masterEnv, 'saw');
    addTone(buf, t + beat * 0.5, beat * 0.42, f, f, 0.16 * masterEnv, 'tri');
  }
}

function writeWav(path, buf) {
  const dataBytes = N * 4;
  const out = Buffer.alloc(44 + dataBytes);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + dataBytes, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(dataBytes, 40);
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
