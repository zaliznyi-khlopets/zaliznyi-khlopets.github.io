// Студійний кіно-саунд-дизайн для v7 PromoEp11 (4K шоу + реальні ліцензійні треки Mixkit + SFX):
//   1) public/audio/ep11-sfx.wav  — реальні голоси з 11 ефіру + кіно-SFX (без музики), майстеринг -14 LUFS
//   2) public/audio/ep11-full.wav — реальні голоси + SFX + Mixkit (Silent Descent + Sparta 120 BPM drop), майстеринг -14 LUFS
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const promoDir = import.meta.dirname;
const AUDIO_DIR = path.join(promoDir, 'public', 'audio');
const CUTS_META = path.join(promoDir, 'public', 'clips', 'ep11-show-cuts.json');
mkdirSync(AUDIO_DIR, { recursive: true });

const meta = JSON.parse(readFileSync(CUTS_META, 'utf8'));
const SHOW_DUR = Number(meta.totalSec); // ~27.80s (834f @ 30fps)

// Таймлайн суворо на сітці 120.00 BPM треку Sparta (дроп рівно на 32.00s файлу)
export const TIMELINE = {
  showEnd: SHOW_DUR,
  wastedAt: SHOW_DUR,
  wantedDropAt: +(SHOW_DUR + 1.5).toFixed(3), // 1.50s (45f) на WASTED -> вибух WANTED
  gameStart: +(SHOW_DUR + 3.5).toFixed(3),    // 2.00s (60f = 1 бар) на WANTED ★★★★★
  gameCut2: +(SHOW_DUR + 6.5).toFixed(3),     // +3.00s (90f = 6 доль)
  gameCut3: +(SHOW_DUR + 8.5).toFixed(3),     // +2.00s (60f = 4 долі)
  forecastAt: +(SHOW_DUR + 11.5).toFixed(3),  // +3.00s (90f = 6 доль; гра = 8.00s = 240f)
  verdictAt: +(SHOW_DUR + 15.5).toFixed(3),   // +4.00s (120f = 2 бари)
  totalDur: +(SHOW_DUR + 20.0).toFixed(3),    // +4.50s (135f = 9 доль) -> всього ~47.80s
};

const SR = 44100;
const DUR = TIMELINE.totalDur;
const N = Math.floor(SR * DUR);

const makeBuffers = () => ({ L: new Float32Array(N), R: new Float32Array(N) });
function addSample(buf, i, l, r = l) {
  if (i < 0 || i >= N) return;
  buf.L[i] += l;
  buf.R[i] += r;
}

const ROOM_TAPS = [
  [23, 0.28, 0.19],
  [41, 0.18, 0.27],
  [67, 0.19, 0.14],
  [109, 0.11, 0.16],
  [163, 0.08, 0.10],
];

function addReverbTail(buf, tStart, dur, taps, decay = 0.42) {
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
          : Math.sin(phase);
    const env = Math.min(1, k / Math.max(1, SR * attack)) * Math.pow(1 - u, decayPow);
    addSample(buf, s0 + k, raw * env * gl, raw * env * gr);
  }
}

let seed = 9187;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

function addNoise(buf, t0, dur, amp, lp = 0.25, hp = 0.0, pan = 0) {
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
    const env = Math.min(1, k / Math.max(1, SR * 0.005)) * Math.pow(1 - u, 1.55);
    addSample(buf, s0 + k, out * env * gl, out * env * gr);
  }
}

function addWhoosh(buf, t0, dur = 0.42, panDir = 1, amp = 0.28) {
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
    addSample(buf, s0 + k, py * amp * bell * (1 - Math.max(0, pan) * 0.55), py * amp * bell * (1 + Math.min(0, pan) * 0.55));
  }
}

function addBraam(buf, t0, fBase = 55, dur = 1.2) {
  const tmp = makeBuffers();
  addTone(tmp, t0, dur * 0.7, fBase * 2.0, fBase * 0.52, 0.45, 'sine', 0, 0.01, 1.45);
  for (const [mult, pan, amp] of [
    [1.0, -0.45, 0.14],
    [1.007, 0.45, 0.14],
    [1.498, -0.25, 0.09],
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
  addReverbTail(tmp, t0, dur, ROOM_TAPS, 0.4);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + dur + 0.35) * SR)); i++) {
    addSample(buf, i, tmp.L[i], tmp.R[i]);
  }
}

function addHorn(buf, t0, dur = 1.0) {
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
      addSample(tmp, s0 + k, lp * env * 0.09 * (1 - Math.max(0, pan) * 0.4), lp * env * 0.09 * (1 + Math.min(0, pan) * 0.4));
    }
  }
  addReverbTail(tmp, t0, dur, ROOM_TAPS, 0.48);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + dur + 0.35) * SR)); i++) {
    addSample(buf, i, tmp.L[i], tmp.R[i]);
  }
}

function addParryClang(buf, t0) {
  const tmp = makeBuffers();
  addTone(tmp, t0, 0.2, 1320, 2093, 0.16, 'tri', -0.18, 0.003, 1.6);
  addTone(tmp, t0 + 0.03, 0.26, 1760, 2637, 0.13, 'sine', 0.18, 0.004, 1.8);
  addNoise(tmp, t0, 0.09, 0.18, 0.88, 0.72, 0);
  addReverbTail(tmp, t0, 0.25, ROOM_TAPS, 0.42);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + 0.5) * SR)); i++) addSample(buf, i, tmp.L[i], tmp.R[i]);
}

function addIronRoar(buf, t0) {
  const tmp = makeBuffers();
  addTone(tmp, t0, 0.5, 140, 36, 0.46, 'sine', 0, 0.004, 1.5);
  [220, 330, 440].forEach((f, i) => addTone(tmp, t0 + i * 0.03, 0.3, f, f * 1.15, 0.08, 'saw', (i - 1) * 0.22, 0.01, 1.6));
  addNoise(tmp, t0, 0.25, 0.22, 0.45, 0.35, 0);
  addReverbTail(tmp, t0, 0.35, ROOM_TAPS, 0.4);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + 0.7) * SR)); i++) addSample(buf, i, tmp.L[i], tmp.R[i]);
}

function addJingleBells(buf, t0) {
  const tmp = makeBuffers();
  [1318.51, 1567.98, 2093.0, 2637.02].forEach((f, i) => {
    addTone(tmp, t0 + i * 0.05, 0.32, f, f * 1.005, 0.055, i % 2 ? 'sine' : 'tri', (i - 1.5) * 0.22, 0.003, 2.0);
  });
  addNoise(tmp, t0, 0.12, 0.075, 0.94, 0.88, 0.1);
  addReverbTail(tmp, t0, 0.32, ROOM_TAPS, 0.45);
  for (let i = Math.floor(t0 * SR); i < Math.min(N, Math.floor((t0 + 0.7) * SR)); i++) addSample(buf, i, tmp.L[i], tmp.R[i]);
}

function addFlapClick(buf, t0, pan = 0) {
  addNoise(buf, t0, 0.024, 0.2, 0.4, 0.82, pan);
  addTone(buf, t0, 0.016, 2100, 950, 0.07, 'tri', pan);
}

function mixShowWav(buf, wavPath, gain = 0.92, fadeOutStart = SHOW_DUR - 0.18, fadeOutEnd = SHOW_DUR) {
  const raw = readFileSync(wavPath);
  const idx = raw.indexOf(Buffer.from('data'));
  if (idx === -1) throw new Error(`Missing WAV data chunk in ${wavPath}`);
  const chunkSize = raw.readUInt32LE(idx + 4);
  const dataStart = idx + 8;
  const maxFrames = Math.min(N, Math.floor(Math.min(chunkSize, raw.length - dataStart) / 4));
  for (let i = 0; i < maxFrames; i++) {
    const t = i / SR;
    let env = gain;
    if (t >= fadeOutStart) {
      env *= Math.max(0, 1 - (t - fadeOutStart) / Math.max(0.01, fadeOutEnd - fadeOutStart));
    }
    const off = dataStart + i * 4;
    buf.L[i] += (raw.readInt16LE(off) / 32768) * env;
    buf.R[i] += (raw.readInt16LE(off + 2) / 32768) * env;
  }
}

function populateVoicesAndSfx(buf) {
  const T = TIMELINE;
  const antiBonusAt = meta.cuts[1]?.endSec ? meta.cuts[1].startSec + 2.4 : 5.0;
  const flip3At = meta.cuts[2]?.startSec ?? 7.4;

  // АКТ 1: живий звук 11 ефіру + делікатні акценти на повороті «+2 кг» та «−3 кг»
  mixShowWav(buf, path.join(AUDIO_DIR, 'ep11-show-voice.wav'), 0.94, T.showEnd - 0.15, T.showEnd);
  addTone(buf, antiBonusAt, 0.48, 86, 34, 0.28, 'sine', 0, 0.006, 1.7);
  addNoise(buf, antiBonusAt, 0.12, 0.12, 0.6, 0.4, 0);
  addTone(buf, flip3At + 2.0, 0.45, 74, 30, 0.26, 'sine', 0, 0.008, 1.8);

  // АКТ 2: WASTED (тиша перед ударом -> важкий суб-удар + браам) -> WANTED дроп (рівно на 32.00s Sparta!)
  addTone(buf, T.wastedAt, 0.78, 120, 28, 0.56, 'sine', 0, 0.003, 1.4);
  addBraam(buf, T.wastedAt + 0.02, 55.0, 1.15);
  addNoise(buf, T.wastedAt, 0.2, 0.22, 0.55, 0.72, 0);

  // Дроп на WANTED ★ ★ ★ ★ ★
  addNoise(buf, T.wantedDropAt - 0.06, 0.12, 0.3, 0.85, 0.45, -0.2);
  addBraam(buf, T.wantedDropAt, 61.74, 1.25);
  addHorn(buf, T.wantedDropAt + 0.02, 0.95);
  addJingleBells(buf, T.wantedDropAt + 0.06);

  // АКТ 3: Зимова Гра 2.0 на біт 120 BPM
  addWhoosh(buf, T.gameStart - 0.08, 0.32, 1, 0.22);
  addJingleBells(buf, T.gameStart + 1.35);
  addWhoosh(buf, T.gameCut2 - 0.08, 0.3, -1, 0.24);
  addParryClang(buf, T.gameCut2 + 0.5);
  addJingleBells(buf, T.gameCut2 + 0.55);
  addWhoosh(buf, T.gameCut3 - 0.08, 0.32, 1, 0.26);
  addIronRoar(buf, T.gameCut3 + 0.08);

  // АКТ 4: Темний перегін + Сайт + Story Card
  addWhoosh(buf, T.forecastAt - 0.12, 0.38, -1, 0.24);
  for (let i = 0; i < 6; i++) addFlapClick(buf, T.forecastAt + 0.55 + i * 0.22, i % 2 ? -0.18 : 0.18);
  addJingleBells(buf, T.forecastAt + 2.2);

  // АКТ 5: KYRYLO.SITE + Голосування
  addWhoosh(buf, T.verdictAt - 0.1, 0.35, 1, 0.24);
  addHorn(buf, T.verdictAt + 0.05, 1.0);
  addJingleBells(buf, T.verdictAt + 0.18);
  addTone(buf, T.verdictAt + 1.25, 0.3, 987.77, 1318.5, 0.11, 'sine', 0.15, 0.005, 1.6);
}

function writeWav(filePath, buf) {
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
    const l = Math.max(-1, Math.min(1, buf.L[i]));
    const r = Math.max(-1, Math.min(1, buf.R[i]));
    out.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    out.writeInt16LE(Math.round(r * 32767), 44 + i * 4 + 2);
  }
  writeFileSync(filePath, out);
}

const dryPath = path.join(AUDIO_DIR, '_ep11-sfx-dry.wav');
const sfxDst = path.join(AUDIO_DIR, 'ep11-sfx.wav');
const fullDst = path.join(AUDIO_DIR, 'ep11-full.wav');
const tensionMp3 = path.join(AUDIO_DIR, 'music-tension.mp3');
const dropMp3 = path.join(AUDIO_DIR, 'music-drop.mp3');

const sfxBuf = makeBuffers();
populateVoicesAndSfx(sfxBuf);
writeWav(dryPath, sfxBuf);

// 1) Майстеринг чистої SFX-версії (-14 LUFS, без кліпінгу)
execFileSync(
  'ffmpeg',
  [
    '-y',
    '-i',
    dryPath,
    '-af',
    `aresample=${SR},alimiter=limit=0.92,loudnorm=I=-14:TP=-1.0:LRA=11`,
    '-ar',
    String(SR),
    '-ac',
    '2',
    '-acodec',
    'pcm_s16le',
    sfxDst,
  ],
  { stdio: 'inherit' },
);

// 2) Мікс з реальними треками Mixkit:
//    - music-tension.mp3 ("Silent Descent"): старт з 38s, м'яко під голосами в Акті 1, затухання за 0.25s до WASTED
//    - music-drop.mp3 ("Sparta"): старт з 30.50s у момент T.wastedAt -> дроп 32.00s падає ТОЧНО у T.wantedDropAt!
const T = TIMELINE;
const tensionDur = +(T.showEnd - 0.25).toFixed(3);
const tensionFadeOut = +(tensionDur - 0.45).toFixed(3);
const dropDur = +(DUR - T.wastedAt).toFixed(3);
const dropDelayMs = Math.round(T.wastedAt * 1000);
const forecastRel = +(T.forecastAt - T.wastedAt).toFixed(3);
const verdictRel = +(T.verdictAt - T.wastedAt).toFixed(3);
const endFadeRel = +(dropDur - 1.2).toFixed(3);

const filterMix = [
  `[0:a]aresample=${SR},aformat=channel_layouts=stereo[voice_sfx]`,
  `[1:a]atrim=start=38.0:duration=${tensionDur},asetpts=PTS-STARTPTS,aresample=${SR},aformat=channel_layouts=stereo,` +
    `volume='if(lt(t,7.40),0.10,0.16)':eval=frame,afade=t=in:st=0:d=0.6,afade=t=out:st=${tensionFadeOut}:d=0.45[mus_act1]`,
  `[2:a]atrim=start=30.50:duration=${dropDur},asetpts=PTS-STARTPTS,aresample=${SR},aformat=channel_layouts=stereo,` +
    `volume='if(lt(t,1.45),0.32,if(between(t,${forecastRel},${verdictRel}),0.38,0.56))':eval=frame,` +
    `afade=t=in:st=0:d=0.25,afade=t=out:st=${endFadeRel}:d=1.2,adelay=${dropDelayMs}|${dropDelayMs}[mus_drop]`,
  `[voice_sfx][mus_act1][mus_drop]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.92,loudnorm=I=-14:TP=-1.0:LRA=11[aout]`,
].join(';');

execFileSync(
  'ffmpeg',
  [
    '-y',
    '-i',
    dryPath,
    '-i',
    tensionMp3,
    '-i',
    dropMp3,
    '-filter_complex',
    filterMix,
    '-map',
    '[aout]',
    '-ar',
    String(SR),
    '-ac',
    '2',
    '-acodec',
    'pcm_s16le',
    '-t',
    DUR.toFixed(2),
    fullDst,
  ],
  { stdio: 'inherit' },
);

rmSync(dryPath, { force: true });
console.log('AUDIO READY:', JSON.stringify(TIMELINE));
