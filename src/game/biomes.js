// Біоми Експресу: кожне коло після фіналу змінює небо, туман, світло, порядок босів та ігровий мутатор.
// Чистий модуль без three.js — використовується у world.js, runner.js, boss.js і Node-симуляторі.

export const EXPRESS_BIOMES = [
  {
    id: 'neon_kyiv',
    name: 'Неоновий Київ',
    short: 'Неон Київ',
    mutator: 'Швидкі стрілки',
    sky: ['#090421', '#1b114d', '#d93d94'],
    fog: '#261448',
    ground: '#16132e',
    grass: '#10283d',
    bed: '#2d2842',
    hemi: ['#7ce8ff', '#3a1b45', 1.6],
    key: ['#ff66c4', 1.75],
    moon: ['#00f5d4', 1.25],
    lamp: '#00f5d4',
    stars: 0.9,
    sun: 0,
    rim: ['#00f5d4', 0.48],
    fogNear: 42,
    fogFar: 235,
    springBonus: 1.25,
    jetpackBonus: 1.0,
    roofBonus: 1.0,
    kgBonus: 1.0,
    bossAggro: 1.0,
    weather: {
      snowOn: false,
      snowColor: '#00f5d4',
      snowSize: 0.24,
      snowOpacity: 0.0,
      snowSpeedY: 0,
      snowDriftX: 0,
      snowSwirl: 0,
      dustColor: '#00f5d4',
      dustAltColor: '#ff66c4',
      dustSize: 0.42,
      dustOpacity: 0.88,
      dustSpeedY: 1.9,
      dustDriftX: 0.25,
    },
  },
  {
    id: 'crimson_steppe',
    name: 'Захід над степом',
    short: 'Захід степу',
    mutator: 'Даховий маршрут',
    sky: ['#2c0b14', '#8e2420', '#ff9b42'],
    fog: '#6d2a24',
    ground: '#2b1a16',
    grass: '#3b2e1a',
    bed: '#4c342b',
    hemi: ['#ffd09e', '#4d1f18', 1.65],
    key: ['#ff9c54', 2.2],
    moon: ['#ff6e40', 1.0],
    lamp: '#ffbe6b',
    stars: 0.2,
    sun: 0.65,
    rim: ['#ff7043', 0.52],
    fogNear: 46,
    fogFar: 255,
    springBonus: 1.55,
    jetpackBonus: 1.0,
    roofBonus: 1.25,
    kgBonus: 1.05,
    bossAggro: 1.08,
    weather: {
      snowOn: false,
      snowColor: '#ff9b42',
      snowSize: 0.24,
      snowOpacity: 0.0,
      snowSpeedY: 0,
      snowDriftX: 0,
      snowSwirl: 0,
      dustColor: '#ff9b42',
      dustAltColor: '#ff6e40',
      dustSize: 0.38,
      dustOpacity: 0.84,
      dustSpeedY: 0.75,
      dustDriftX: 3.4,
    },
  },
  {
    id: 'arctic_aurora',
    name: 'Північне сяйво',
    short: 'Сяйво',
    mutator: 'Небесні потоки',
    sky: ['#03151e', '#0a3e47', '#35e08b'],
    fog: '#0d363e',
    ground: '#12262e',
    grass: '#10443d',
    bed: '#374c54',
    hemi: ['#8ef9d6', '#152936', 1.65],
    key: ['#9ef8ff', 1.85],
    moon: ['#35e08b', 1.2],
    lamp: '#8affdf',
    stars: 0.95,
    sun: 0,
    rim: ['#35e08b', 0.5],
    fogNear: 44,
    fogFar: 245,
    springBonus: 1.2,
    jetpackBonus: 1.55,
    roofBonus: 1.05,
    kgBonus: 1.1,
    bossAggro: 1.12,
    weather: {
      snowOn: true,
      snowColor: '#8affdf',
      snowSize: 0.34,
      snowOpacity: 0.92,
      snowSpeedY: 1.85,
      snowDriftX: 0.35,
      snowSwirl: 1.65,
      dustColor: '#35e08b',
      dustAltColor: '#9ef8ff',
      dustSize: 0.30,
      dustOpacity: 0.58,
      dustSpeedY: 0.35,
      dustDriftX: 0.2,
    },
  },
  {
    id: 'iron_storm',
    name: 'Залізна буря',
    short: 'Буря',
    mutator: 'Подвійний натиск',
    sky: ['#0a0f18', '#1f293d', '#6e7e99'],
    fog: '#1e2736',
    ground: '#161b26',
    grass: '#1b2430',
    bed: '#343b47',
    hemi: ['#a5b8d9', '#1e222e', 1.5],
    key: ['#ffd23f', 2.0],
    moon: ['#9fc0ff', 1.15],
    lamp: '#ffd23f',
    stars: 0.35,
    sun: 0,
    rim: ['#ffd23f', 0.54],
    fogNear: 34,
    fogFar: 190,
    springBonus: 1.15,
    jetpackBonus: 1.15,
    roofBonus: 1.1,
    kgBonus: 1.18,
    bossAggro: 1.22,
    weather: {
      snowOn: true,
      snowColor: '#a5c4ff',
      snowSize: 0.28,
      snowOpacity: 0.90,
      snowSpeedY: 11.5,
      snowDriftX: -4.2,
      snowSwirl: 0.35,
      dustColor: '#ffd23f',
      dustAltColor: '#a5c4ff',
      dustSize: 0.26,
      dustOpacity: 0.44,
      dustSpeedY: -1.4,
      dustDriftX: -2.4,
    },
  },
  {
    id: 'solar_eclipse',
    name: 'Сонячне затемнення',
    short: 'Затемнення',
    mutator: 'Режим легенди',
    sky: ['#020205', '#120a04', '#ffaa00'],
    fog: '#1b1106',
    ground: '#130e0a',
    grass: '#1f190e',
    bed: '#2d2418',
    hemi: ['#ffd873', '#211408', 1.48],
    key: ['#ffbe33', 2.4],
    moon: ['#ffe89e', 1.2],
    lamp: '#ffd23f',
    stars: 1.0,
    sun: 0.15,
    rim: ['#ffbf2f', 0.58],
    fogNear: 38,
    fogFar: 225,
    springBonus: 1.35,
    jetpackBonus: 1.35,
    roofBonus: 1.2,
    kgBonus: 1.28,
    bossAggro: 1.3,
    weather: {
      snowOn: false,
      snowColor: '#ffd23f',
      snowSize: 0.28,
      snowOpacity: 0.0,
      snowSpeedY: 0,
      snowDriftX: 0,
      snowSwirl: 0,
      dustColor: '#ffd23f',
      dustAltColor: '#ff9b2f',
      dustSize: 0.46,
      dustOpacity: 0.90,
      dustSpeedY: 0.65,
      dustDriftX: -0.9,
    },
  },
];

/**
 * Повертає індекс палітри станції для позиції z, або null якщо активний біом Експресу (biomeLock).
 * Єдине джерело правди: коли біом заблокований, станції маршруту НЕ перебивають його палітру.
 */
export function resolveRoutePalette(z, route, palLead = 220, biomeLock = null) {
  if (biomeLock) return null;
  let want = 0;
  for (let i = 0; i < route.length; i++) {
    if (-z >= route[i].at - palLead) want = i;
  }
  return want;
}

/** Повертає біом Експресу для кола lap >= 1 (для основного маршруту lap <= 0 -> null). */
export function getExpressBiome(lap = 0) {
  const l = Math.floor(Number(lap) || 0);
  if (l <= 0) return null;
  const idx = (l - 1) % EXPRESS_BIOMES.length;
  return { ...EXPRESS_BIOMES[idx], index: idx, paletteIdx: 5 + idx, lap: l };
}

/** Детермінований перемішаний порядок босів на колах Експресу (без повтору 1→2→3 і без двох однакових підряд). */
export function expressBossForLap(seed = 1, lap = 1) {
  const l = Math.max(1, Math.floor(Number(lap) || 1));
  const base = Math.abs(Math.floor(Number(seed) || 1));
  const order = [1, 2, 3];
  const cycle = Math.floor((l - 1) / 3);
  // Переставляємо трійку залежно від seed і циклу (простий детермінований swap)
  const s = (base + cycle * 131 + 17) % 6;
  const perms = [
    [2, 1, 3],
    [3, 1, 2],
    [2, 3, 1],
    [3, 2, 1],
    [1, 3, 2],
    [1, 2, 3],
  ];
  const p = perms[s] || order;
  return p[(l - 1) % 3];
}
