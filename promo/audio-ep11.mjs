// Студійний кіно-саунд-дизайн для PromoEp11 (20.00 с = 600 кадрів @ 30fps, 44100 Гц stereo WAV):
//   1) public/audio/ep11-sfx.wav  — тільки кінематографічні SFX (під войс Кирила чи трендовий звук)
//   2) public/audio/ep11-full.wav — SFX + Dark Train 138 BPM саундтрек (808 glide bass, sidechain, reverb, металева колія)
import { mkdirSync, writeFileSync } from 'node:fs';

const SR = 44100;
const DUR = 20.0;
const N = Math.floor(SR * DUR);
mkdirSync('public/audio', { recursive: true });

const makeBuffers = () => ({ L: new Float32Array(N), R: new Float32Array(N) });
function addSample(buf, i, l, r = l) {
  if (i < 0 || i >= N) return;
  buf.L[i] += l;
  buf.R[i] += r;
}

// Стерео мульти-теп кіно-реверберація з м'яким загасанням
function addReverbTail(buf, tStart, dur, taps, decay = 0.45) {
  const s0 = Math.floor(tStart * SR);
  const len = Math.floor(dur * SR);
  for (const [delayMs, gainL, gainR] of taps) {
    const d = Math.floor((delayMs / 1000) * SR);
    for (let k = len - 1; k >= 0; k--) {
      const src = s0 + k;
      const dst = src + d;
      if (src >= 0 && dst < N) {
        const env = Math.pow(1 - k / len, 1.3) * decay;
        buf.L[dst] += buf.L[src] * gainL * env;
        buf.R[dst] += buf.R[src] * gainR * env;
      }
    }
  }
}

const ROOM_TAPS = [
  [23, 0.28, 0.19],
  [41, 0.18, 0.27],
  [67, 0.19, 0.14],
  [109, 0.11, 0.16],
  [163, 0.08, 0.10],
];

function addTone(buf, t0, dur, f0, f1, amp, type = 'sine', pan = 0, attack = 0.008, decayPow = 1.8) {
  const s0 = Math.floor(t0 * SR);
  const len = Math.floor(dur * SR);
  const gl = amp * (1 - Math.max(0, pan) * 0.45);
  const gr = amp * (1 + Math.min(0, pan) * 0.45);
  let phase = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    const f = f0 * Math.pow(Math.max(1, f1) / Math.max(1, f0), u);
    phase += (2 * Math.PI * f) / SR;
    const raw =
      type === 'tri'
        ? (2 / Math.PI) * Math.asin(Math.sin(phase))
        : type === 'saw'
          ? ((phase / Math.PI) % 2) - 1
          : type === 'sq'
            ? Math.sin(phase) >= 0
              ? 1
              : -1
            : Math.sin(phase);
    const env = Math.min(1, k / Math.max(1, SR * attack)) * Math.pow(1 - u, decayPow);
    addSample(buf, s0 + k, raw * env * gl, raw * env * gr);
  }
}

let seed = 9187;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

function addNoise(buf, t0, dur, amp, lp = 0.25, hp = 0.0, pan = 0, rev = false) {
  const s0 = Math.floor(t0 * SR);
  const len = Math.floor(dur * SR);
  const gl = amp * (1 - Math.max(0, pan) * 0.45);
  const gr = amp * (1 + Math.min(0, pan) * 0.45);
  let y = 0;
  let prevX = 0;
  let prevY = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    y += lp * (rnd() - y);
    let out = y;
    if (hp > 0) {
      prevY = hp * (prevY + out - prevX);
      prevX = out;
      out = prevY;
    }
    const env = rev
      ? Math.pow(u, 2.3) * Math.min(1, (1 - u) * 18)
      : Math.min(1, k / Math.max(1, SR * 0.005)) * Math.pow(1 - u, 1.55);
    addSample(buf, s0 + k, out * env * gl, out * env * gr);
  }
}

function addWhoosh(buf, t0, dur = 0.48, panDir = 1, amp = 0.34) {
  const s0 = Math.floor(t0 * SR);
  const len = Math.floor(dur * SR);
  let y = 0;
  let px = 0;
  let py = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    const lp = 0.12 + 0.55 * Math.sin(u * Math.PI);
    y += lp * (rnd() - y);
    py = 0.65 * (py + y - px);
    px = y;
    const bell = Math.pow(Math.sin(u * Math.PI), 1.6);
    const pan = panDir * (u * 2 - 1) * 0.7;
    const gl = amp * bell * (1 - Math.max(0, pan) * 0.55);
    const gr = amp * bell * (1 + Math.min(0, pan) * 0.55);
    addSample(buf, s0 + k, py * gl, py * gr);
  }
}

function addBraam(buf, t0, fBase = 55, dur = 1.35) {
  const tmp = makeBuffers();
  addTone(tmp, t0, dur * 0.7, fBase * 2.0, fBase * 0.52, 0.48, 'sine', 0, 0.01, 1.45);
  for (const [mult, pan, amp] of [
    [1.0, -0.45, 0.16],
    [1.007, 0.45, 0.16],
    [1.498, -0.25, 0.10],
    [2.0, 0.25, 0.11],
  ]) {
    const s0 = Math.floor(t0 * SR);
    const len = Math.floor(dur * SR);
    let ph = 0;
    let lp = 0;
    for (let k = 0; k < len; k++) {
      const u = k / len;
      ph += (2 * Math.PI * fBase * mult) / SR;
      const saw = ((ph / Math.PI) % 2) - 1;
      lp += 0.095 * (saw - lp);
      const env = Math.min(1, k / (SR * 0.03)) * Math.pow(1 - u, 1.55);
      const s = Math.tanh(lp * 1.4) * env * amp;
      addSample(tmp, s0 + k, s * (1 - Math.max(0, pan) * 0.4), s * (1 + Math.min(0, pan) * 0.4));
    }
  }
  addReverbTail(tmp, t0, dur, ROOM_TAPS, 0.42);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + dur + 0.35) * SR)); i++) {
    addSample(buf, i, tmp.L[i], tmp.R[i]);
  }
}

function addHorn(buf, t0, dur = 1.05) {
  const tmp = makeBuffers();
  for (const [hz, pan] of [
    [293.66, -0.35],
    [349.23, 0],
    [440.0, 0.35],
  ]) {
    const s0 = Math.floor(t0 * SR);
    const len = Math.floor(dur * SR);
    let ph = 0;
    let lp = 0;
    for (let k = 0; k < len; k++) {
      const u = k / len;
      ph += (2 * Math.PI * hz) / SR;
      const saw = ((ph / Math.PI) % 2) - 1;
      lp += 0.16 * (saw - lp);
      const env = Math.min(1, k / (SR * 0.04)) * Math.min(1, (1 - u) * 3.2);
      addSample(tmp, s0 + k, lp * env * 0.10 * (1 - Math.max(0, pan) * 0.4), lp * env * 0.10 * (1 + Math.min(0, pan) * 0.4));
    }
  }
  addReverbTail(tmp, t0, dur, ROOM_TAPS, 0.5);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + dur + 0.35) * SR)); i++) {
    addSample(buf, i, tmp.L[i], tmp.R[i]);
  }
}

function addFlapClick(buf, t0, pan = 0) {
  addNoise(buf, t0, 0.026, 0.24, 0.4, 0.82, pan);
  addTone(buf, t0, 0.018, 2100, 950, 0.08, 'tri', pan);
}

function addHeartbeat(buf, t0) {
  addTone(buf, t0, 0.18, 72, 34, 0.36, 'sine', 0, 0.008, 2.0);
  addTone(buf, t0 + 0.17, 0.22, 62, 30, 0.26, 'sine', 0, 0.010, 1.8);
}

function addCrtKill(buf, t0) {
  // Резкий 14 кГц -> 85 Гц ТВ-схлоп + статик-спалах -> мёртвая тишина до дропа
  addNoise(buf, t0 - 0.12, 0.16, 0.30, 0.72, 0.55, 0);
  addTone(buf, t0, 0.34, 13800, 82, 0.26, 'sine', 0, 0.002, 2.2);
  addTone(buf, t0, 0.24, 160, 32, 0.48, 'sine', 0, 0.002, 1.8);
  addNoise(buf, t0 + 0.04, 0.22, 0.20, 0.5, 0.8, 0);
}

function addParryClang(buf, t0) {
  const tmp = makeBuffers();
  addTone(tmp, t0, 0.22, 1320, 2093, 0.18, 'tri', -0.18, 0.003, 1.6);
  addTone(tmp, t0 + 0.03, 0.28, 1760, 2637, 0.14, 'sine', 0.18, 0.004, 1.8);
  addNoise(tmp, t0, 0.10, 0.22, 0.88, 0.72, 0);
  addReverbTail(tmp, t0, 0.28, ROOM_TAPS, 0.45);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + 0.55) * SR)); i++) addSample(buf, i, tmp.L[i], tmp.R[i]);
}

function addIronRoar(buf, t0) {
  const tmp = makeBuffers();
  addTone(tmp, t0, 0.55, 140, 36, 0.54, 'sine', 0, 0.004, 1.5);
  [220, 330, 440, 660].forEach((f, i) => addTone(tmp, t0 + i * 0.03, 0.32, f, f * 1.15, 0.09, 'saw', (i - 1.5) * 0.22, 0.01, 1.6));
  addNoise(tmp, t0, 0.28, 0.26, 0.45, 0.35, 0);
  addReverbTail(tmp, t0, 0.4, ROOM_TAPS, 0.42);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + 0.75) * SR)); i++) addSample(buf, i, tmp.L[i], tmp.R[i]);
}

function add808Glide(buf, t0, dur, fStart, fEnd, amp, beatLen) {
  const s0 = Math.floor(t0 * SR);
  const len = Math.floor(dur * SR);
  let phase = 0;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    const tAbs = t0 + k / SR;
    // Плавный glide во второй половине ноты
    const glide = u < 0.45 ? 0 : Math.pow((u - 0.45) / 0.55, 1.4);
    const f = fStart * Math.pow(fEnd / fStart, glide);
    phase += (2 * Math.PI * f) / SR;
    const raw = Math.sin(phase) + 0.22 * Math.sin(phase * 2) + 0.08 * Math.sin(phase * 3);
    // Sidechain pumping в такт кіку (перші ~90 мс кожної долі)
    const phaseBeat = ((tAbs - 4.13) % beatLen + beatLen) % beatLen;
    const sc = phaseBeat < 0.095 ? Math.pow(phaseBeat / 0.095, 1.5) : 1.0;
    const env = Math.min(1, k / (SR * 0.01)) * Math.pow(1 - u, 1.2) * (0.28 + 0.72 * sc);
    const out = Math.tanh(raw * 1.15) * env * amp;
    addSample(buf, s0 + k, out, out);
  }
}

function populateSfx(buf) {
  // === ACT 1 (0.00s - 4.13s): Табло 150 -> 145, пульс, шок «АНТИБОНУС · ВИБУВ», CRT Kill @ 3.25s ===
  addTone(buf, 0.0, 3.2, 46, 44, 0.14, 'sine', 0, 0.15, 0.8); // суб-дрон напряжения
  addHeartbeat(buf, 0.15);
  addHeartbeat(buf, 0.82);
  for (let i = 0; i < 6; i++) addFlapClick(buf, 0.24 + i * 0.075, i % 2 ? 0.25 : -0.25);
  addTone(buf, 0.82, 0.36, 659.25, 659.25, 0.14, 'sine', -0.2);
  addTone(buf, 0.92, 0.45, 880.0, 880.0, 0.15, 'sine', 0.2);

  // Frame 38..40 (~1.28s): ШОК «АНТИБОНУС!» — саб-удар + глитч-свист + браам
  addNoise(buf, 1.26, 0.14, 0.35, 0.85, 0.45, -0.3);
  addTone(buf, 1.28, 0.78, 118, 28, 0.62, 'sine', 0, 0.004, 1.3);
  addBraam(buf, 1.32, 73.42, 1.35);

  // Frame 64 (~2.13s): «−5 КГ І ВИЛІТ.» — второй тяжелый акцент
  addTone(buf, 2.13, 0.55, 92, 30, 0.52, 'sine', 0, 0.004, 1.4);
  addNoise(buf, 2.13, 0.18, 0.28, 0.5, 0.4, 0.25);

  // Frame 97 (~3.25s): CRT TV Power-Off -> тишина 3.65s..4.10s!
  addCrtKill(buf, 3.25);

  // === ACT 2 (3.87s - 9.00s): Пробудження + Боси 2.0 + Неонові ворота + Залізна воля ===
  addNoise(buf, 3.68, 0.20, 0.22, 0.6, 0.65, 0, true);
  addBraam(buf, 3.87, 55.0, 1.25);
  addHorn(buf, 3.90, 0.95);
  // 5.00s (Cut 2: Бос 3 Суддя Антибонусу + прохід крізь зелені ворота)
  addParryClang(buf, 5.00);
  addTone(buf, 5.02, 0.45, 108, 34, 0.50, 'sine', 0, 0.004, 1.4);
  addWhoosh(buf, 5.80, 0.32, 1, 0.28);
  // 6.67s (Cut 3: Сліпий перегін + Залізна воля + ударна хвиля)
  addIronRoar(buf, 6.67);
  addParryClang(buf, 7.20);
  // 7.93s (Cut 4: Бос 2 Потяг-Буфет + Перки)
  addFlapClick(buf, 7.93, -0.25);
  addFlapClick(buf, 8.05, 0.25);
  addWhoosh(buf, 8.55, 0.44, 1, 0.35);

  // === ACT 3 (9.00s - 12.47s): «Темний перегін» + крива до 3.01 ===
  addBraam(buf, 9.00, 61.74, 1.1);
  for (let i = 0; i < 8; i++) addFlapClick(buf, 9.45 + i * 0.09, i % 2 ? -0.18 : 0.18);
  addTone(buf, 11.00, 0.6, 587.33, 587.33, 0.13, 'sine', -0.2);
  addTone(buf, 11.12, 0.72, 880.0, 880.0, 0.14, 'sine', 0.2);
  addWhoosh(buf, 12.05, 0.42, -1, 0.34);

  // === ACT 4 (12.47s - 16.20s): «Народні −5 000 кг» + 2.0 Story Card ===
  addBraam(buf, 12.47, 65.41, 1.1);
  [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((f, i) =>
    addTone(buf, 13.20 + i * 0.075, 0.36, f, f * 1.015, 0.10, 'tri', (i - 2) * 0.22, 0.008, 1.5),
  );
  addWhoosh(buf, 15.75, 0.42, 1, 0.36);

  // === ACT 5 (16.20s - 20.00s): KYRYLO.SITE + Verdict Poll ===
  addBraam(buf, 16.20, 55.0, 1.5);
  addHorn(buf, 16.24, 1.15);
  [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) =>
    addTone(buf, 16.58 + i * 0.08, 0.7, f, f, 0.09, 'tri', (i - 2) * 0.16, 0.01, 1.5),
  );
  addTone(buf, 17.65, 0.24, 987.77, 1318.5, 0.11, 'sine', 0.15, 0.005, 1.6);
}

function addMusic(buf) {
  const bpm = 138;
  const beat = 60 / bpm; // ~0.4348s
  const startAt = 4.13; // ровно на вспышке фары Акта 2
  const notes = [
    [73.42, 73.42],
    [73.42, 87.31],
    [87.31, 98.0],
    [82.41, 73.42],
    [73.42, 65.41],
    [65.41, 73.42],
    [98.0, 110.0],
    [82.41, 55.0],
  ];

  // Сразу ставим 808 glides каждые 2 удара с сайдчейном
  let step = 0;
  for (let t = startAt; t < DUR - 0.5; t += beat * 2) {
    const [f0, f1] = notes[step % notes.length];
    const duckEnv = Math.min(1, (DUR - t) / 1.1);
    add808Glide(buf, t, Math.min(beat * 1.95, DUR - t - 0.1), f0, f1, 0.27 * duckEnv, beat);
    step++;
  }

  // Кики, снейры с ревербом, металлический ж/д цокот колес 1/16
  let b = 0;
  for (let t = startAt; t < DUR - 0.35; t += beat) {
    const fadeOut = Math.min(1, (DUR - t) / 1.0);
    // Упругий punchy kick
    addTone(buf, t, 0.19, 155, 42, 0.38 * fadeOut, 'sine', 0, 0.003, 1.85);
    addNoise(buf, t, 0.025, 0.14 * fadeOut, 0.65, 0.2);

    // Хлесткий снейр + реверб на 2 и 4 долях
    if (b % 2 === 1) {
      const tmp = makeBuffers();
      addNoise(tmp, t, 0.15, 0.28 * fadeOut, 0.62, 0.68, -0.08);
      addTone(tmp, t, 0.085, 235, 130, 0.16 * fadeOut, 'tri', 0.05);
      addReverbTail(tmp, t, 0.22, ROOM_TAPS, 0.32);
      for (let i = Math.floor(t * SR); i < Math.min(N, Math.floor((t + 0.45) * SR)); i++) {
        addSample(buf, i, tmp.L[i], tmp.R[i]);
      }
    }

    // Металлический перестук ж/д шпал 1/16
    for (let s = 1; s < 4; s++) {
      const ts = t + s * beat * 0.25;
      if (ts >= DUR - 0.4) break;
      const pan = s % 2 ? -0.35 : 0.35;
      addNoise(buf, ts, 0.032, (s === 2 ? 0.12 : 0.065) * fadeOut, 0.82, 0.91, pan);
      if (s === 2) addTone(buf, ts, 0.02, 2400, 1800, 0.035 * fadeOut, 'tri', pan);
    }

    // Сдержанный ночной индустриальный синт-стаб на переходах фраз (каждые 4 бита)
    if (b % 4 === 0) {
      const f = notes[(b / 2) % notes.length][0] * 4;
      addTone(buf, t, beat * 0.8, f, f, 0.065 * fadeOut, 'saw', -0.4, 0.02, 1.8);
      addTone(buf, t, beat * 0.8, f * 1.5, f * 1.5, 0.055 * fadeOut, 'tri', 0.4, 0.02, 1.8);
    }
    b++;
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
    const l = Math.max(-1, Math.min(1, Math.tanh(buf.L[i] * 0.9)));
    const r = Math.max(-1, Math.min(1, Math.tanh(buf.R[i] * 0.9)));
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
