// Підготовка реальних кадрів із 11 ефіру (без полів телефону й логотипів ТВ) + портрет для обкладинки WANTED.
// Використання: node prep-show-clips.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const promoDir = import.meta.dirname;
const CLIPS = path.join(promoDir, 'public', 'clips');
const AUDIO = path.join(promoDir, 'public', 'audio');
mkdirSync(CLIPS, { recursive: true });
mkdirSync(AUDIO, { recursive: true });

const SRC = 'C:\\Users\\Giga Chad\\.gemini\\antigravity\\brain\\31dc59b8-b0ef-463f-b506-95e2a309c303\\.user_uploaded\\media_1797518715212_e9f26c04.mp4';

const CUTS = [
  { start: 54.5, dur: 4.5, crop: '340:382:257:0' }, // Ваги 145 / -5
  { start: 98.2, dur: 5.0, crop: '340:382:257:0' }, // Антибонус +2 кг
  { start: 104.8, dur: 4.2, crop: '340:382:257:0' }, // -5 -> -3 + реакція Кирила
  { start: 109.6, dur: 10.0, crop: '360:382:247:0' }, // Поїзд №102 Київ — Лозова
  { start: 156.8, dur: 5.1, crop: '320:382:267:0' }, // Залізний друже, покидаєш проєкт
];

const dramaDst = path.join(CLIPS, 'ep11-show-drama.mp4');
const voiceDst = path.join(AUDIO, 'ep11-show-voice.wav');
const wantedDst = path.join(CLIPS, 'ep11-wanted-portrait.png');

const inputs = CUTS.flatMap((c) => ['-ss', String(c.start), '-t', String(c.dur + 0.5), '-i', SRC]);
const vFilters = CUTS.map(
  (c, i) =>
    `[${i}:v]fps=30,trim=start=0:duration=${c.dur},setpts=PTS-STARTPTS,transpose=2,crop=${c.crop},scale=940:1120:flags=lanczos,unsharp=5:5:0.75:5:5:0.0,setsar=1[v${i}]`,
);
const aFilters = CUTS.map(
  (c, i) => `[${i}:a]atrim=start=0:duration=${c.dur},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo[a${i}]`,
);
const concatIn = CUTS.map((_, i) => `[v${i}][a${i}]`).join('');
const filterComplex = [
  ...vFilters,
  ...aFilters,
  `${concatIn}concat=n=${CUTS.length}:v=1:a=1[vcat][acat]`,
  `[acat]highpass=f=75,dynaudnorm=f=150:g=15[aout]`,
].join(';');

execFileSync(
  'ffmpeg',
  [
    '-y',
    ...inputs,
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
    '28.80',
    dramaDst,
  ],
  { stdio: 'inherit' },
);

execFileSync(
  'ffmpeg',
  ['-y', '-i', dramaDst, '-vn', '-ar', '44100', '-ac', '2', '-acodec', 'pcm_s16le', voiceDst],
  { stdio: 'inherit' },
);

execFileSync(
  'ffmpeg',
  [
    '-y',
    '-ss',
    '158.8',
    '-i',
    SRC,
    '-vf',
    'transpose=2,crop=304:382:275:0,scale=1080:1358:flags=lanczos,unsharp=5:5:0.8:5:5:0.0',
    '-frames:v',
    '1',
    wantedDst,
  ],
  { stdio: 'inherit' },
);

console.log('SHOW CLIPS & WANTED PORTRAIT READY');
