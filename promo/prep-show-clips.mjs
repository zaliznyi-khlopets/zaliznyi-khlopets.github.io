// Підготовка нативних 4K-кадрів із 11 ефіру (9:16 full-bleed без полів і логотипів ТБ) + 4K-портрет для WANTED.
// Використання: node prep-show-clips.mjs [шлях_до_mkv]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const promoDir = import.meta.dirname;
const CLIPS = path.join(promoDir, 'public', 'clips');
const AUDIO = path.join(promoDir, 'public', 'audio');
mkdirSync(CLIPS, { recursive: true });
mkdirSync(AUDIO, { recursive: true });

const SRC =
  process.argv[2] ||
  process.env.EP11_SRC ||
  'C:\\Users\\Giga Chad\\.gemini\\antigravity\\brain\\31dc59b8-b0ef-463f-b506-95e2a309c303\\scratch\\yt-ep11\\ep11-yt-4k.mkv';

// Точні репліки по лінійному аудіо/відео (один лінійний прохід 0..234s — 0.000с розсинхрону):
//   0: 127.00..129.60 (2.60s) — «Мінус п’ять кілограм!» (ваги 145 / -5 -> Кирило)
//   1: 169.30..174.10 (4.80s) — «Але… у тебе є антибонус у плюс 2 кілограми.»
//   2: 174.55..179.55 (5.00s) — «Тому твій фінальний результат складає мінус 3 кілограми.» (-5 -> -3)
//   3: 180.40..182.50 (2.10s) — «В мене зразу зіграла…» (крупний план)
//   4: 182.50..190.70 (8.20s) — «…в голові мелодія. Нічний швидкий поїзд №102 сполученням Київ — Лозова»
//   5: 228.00..229.80 (1.80s) — «Без голосування…» (сцена / табло 2%)
//   6: 229.80..231.40 (1.60s) — «…ти, мій залізний друже…» (крупний план Кирила)
//   7: 231.40..233.10 (1.70s) — «…сьогодні покидаєш проєкт.» (ведучий)
const CUTS = [
  { id: 'minus5',    start: 127.00, dur: 2.60, crop: '1216:2160:1312:0', tag: 'ЕФІР 11 · ЗВАЖУВАННЯ' },
  { id: 'antibonus', start: 169.30, dur: 4.80, crop: '1216:2160:1460:0', tag: 'ШОК · АНТИБОНУС +2 КГ' },
  { id: 'minus3',    start: 174.55, dur: 5.00, crop: '1216:2160:1312:0', tag: 'ФІНАЛЬНИЙ РЕЗУЛЬТАТ · −3 КГ' },
  { id: 'melody',    start: 180.40, dur: 2.10, crop: '1216:2160:1480:0', tag: 'ПОЇЗД №102 · КИЇВ — ЛОЗОВА' },
  { id: 'train102',  start: 182.50, dur: 8.20, crop: '1040:1848:1400:70', tag: 'ПОЇЗД №102 · КИЇВ — ЛОЗОВА' },
  { id: 'verdict1',  start: 228.00, dur: 1.80, crop: '1216:2160:1100:0', tag: 'ВЕРДИКТ · ВИЛІТ З ПРОЄКТУ' },
  { id: 'verdict2',  start: 229.80, dur: 1.60, crop: '1216:2160:1160:0', tag: 'ВЕРДИКТ · ВИЛІТ З ПРОЄКТУ' },
  { id: 'verdict3',  start: 231.40, dur: 1.70, crop: '1216:2160:1550:0', tag: 'ВЕРДИКТ · ВИЛІТ З ПРОЄКТУ' },
];

const totalSec = +CUTS.reduce((acc, c) => acc + c.dur, 0).toFixed(2); // 27.80s = 834f @ 30fps
const totalFrames = Math.round(totalSec * 30);
const maxSourceEnd = Math.ceil(Math.max(...CUTS.map((c) => c.start + c.dur))) + 1;

const dramaDst = path.join(CLIPS, 'ep11-show-drama.mp4');
const voiceDst = path.join(AUDIO, 'ep11-show-voice.wav');
const cutsMetaDst = path.join(CLIPS, 'ep11-show-cuts.json');
const wantedDst = path.join(CLIPS, 'ep11-wanted-portrait.png');

const n = CUTS.length;
const vSplits = CUTS.map((_, i) => `[sv${i}]`).join('');
const aSplits = CUTS.map((_, i) => `[sa${i}]`).join('');

const vFilters = CUTS.map((c, i) => {
  const end = +(c.start + c.dur).toFixed(3);
  return `[sv${i}]trim=start=${c.start}:end=${end},setpts=PTS-STARTPTS,fps=30,crop=${c.crop},scale=1080:1920:flags=lanczos,eq=contrast=1.06:saturation=1.08:brightness=-0.01,unsharp=5:5:0.45:5:5:0.0,setsar=1[v${i}]`;
});

const aFilters = CUTS.map((c, i) => {
  const end = +(c.start + c.dur).toFixed(3);
  return `[sa${i}]atrim=start=${c.start}:end=${end},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo[a${i}]`;
});

const concatIn = CUTS.map((_, i) => `[v${i}][a${i}]`).join('');
const filterComplex = [
  `[0:v]split=${n}${vSplits}`,
  `[0:a]asplit=${n}${aSplits}`,
  ...vFilters,
  ...aFilters,
  `${concatIn}concat=n=${n}:v=1:a=1[vcat][acat]`,
  `[acat]highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=10:release=120,dynaudnorm=f=120:g=11[aout]`,
].join(';');

execFileSync(
  'ffmpeg',
  [
    '-y',
    '-t',
    String(maxSourceEnd),
    '-i',
    SRC,
    '-filter_complex',
    filterComplex,
    '-map',
    '[vcat]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '15',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-t',
    totalSec.toFixed(2),
    dramaDst,
  ],
  { stdio: 'inherit' },
);

execFileSync(
  'ffmpeg',
  ['-y', '-i', dramaDst, '-vn', '-ar', '44100', '-ac', '2', '-acodec', 'pcm_s16le', voiceDst],
  { stdio: 'inherit' },
);

// Геройський 4K-портрет Кирила (суворий кіно-погляд на сцені, t=181.0s — 100% перевірений кадр)
execFileSync(
  'ffmpeg',
  [
    '-y',
    '-ss',
    '176.0',
    '-i',
    SRC,
    '-ss',
    '5.0',
    '-vf',
    'crop=1216:2160:1500:0,scale=1080:1920:flags=lanczos,setsar=1,eq=contrast=1.06:saturation=1.06,unsharp=5:5:0.45:5:5:0.0',
    '-frames:v',
    '1',
    wantedDst,
  ],
  { stdio: 'inherit' },
);

let acc = 0;
const cutsMeta = CUTS.map((c) => {
  const startSec = +acc.toFixed(3);
  const startFrame = Math.round(startSec * 30);
  acc += c.dur;
  const endSec = +acc.toFixed(3);
  const endFrame = Math.round(endSec * 30);
  return { ...c, startSec, endSec, startFrame, endFrame };
});

writeFileSync(
  cutsMetaDst,
  JSON.stringify({ totalSec, totalFrames, cuts: cutsMeta }, null, 2),
);

console.log(`4K LINEAR SHOW CLIPS READY: ${totalSec}s (${totalFrames}f)`);
