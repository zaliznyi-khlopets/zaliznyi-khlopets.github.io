// Дерево розвитку в стилі Dota (3 гілки: Швидкість, Сила, Фарм · рівні 1–3 + синергії) і мета-прогресія «Депо».
import { rng } from './rng.js';
import { tierAtLeast, TIER_RANK } from '../../supabase/functions/_shared/donate-route.js';

export const BRANCHES = {
  agility: { id: 'agility', name: 'Швидкість', color: '#00F5D4', synergyTitle: 'Привид рейок', synergyDesc: '+20% темп скидання на чистому бігу' },
  strength: { id: 'strength', name: 'Сила', color: '#FF5A4D', synergyTitle: 'Залізний титан', synergyDesc: 'Нокаут боса запускає хвилю на 40 м' },
  greed: { id: 'greed', name: 'Фарм', color: '#35E08B', synergyTitle: 'Золотий експрес', synergyDesc: 'Максимальне комбо росте до ×2,25' },
};

export const PERKS = [
  // Гілка: Швидкість (Agility)
  {
    id: 'doubleJump', branch: 'agility', icon: 'bolt', title: 'Подвійний стрибок', tag: 'Швидкість', maxLv: 3,
    desc: 'Другий стрибок у повітрі',
    levels: [
      'Другий стрибок у повітрі: діставай дахи й кулі',
      'Вищий поштовх у повітрі (+18%)',
      'Повітряний удар вниз скидає −3 кг',
    ],
  },
  {
    id: 'hoverMaster', branch: 'agility', icon: 'board', title: 'Майстер скейту', tag: 'Швидкість', maxLv: 3,
    desc: 'Рейковий скейт триває довше і рятує',
    levels: [
      'Рейковий скейт триває +3 с',
      'Зміна колії на скейті +25% швидша',
      'Розбиття щита скейту скидає −4 кг',
    ],
  },
  {
    id: 'dodgeFlow', branch: 'agility', icon: 'target', title: 'Потік уворотів', tag: 'Швидкість', maxLv: 3,
    desc: 'Сильніше «Ледь не зачепив» і комбо',
    levels: [
      'Увороти ×1,4 до скидання ваги',
      'Увороти ×1,8 і +3 до комбо',
      'Увороти ×2,2 і швидкий заряд волі',
    ],
  },
  // Гілка: Сила (Strength)
  {
    id: 'turboDumbbell', branch: 'strength', icon: 'dumbbell', title: 'Турбо-гантеля', tag: 'Сила', maxLv: 3,
    desc: 'Швидше розбирає босів',
    levels: [
      'Удар гантелею зносить 2 HP боса',
      'Відбитий снаряд (парі) зносить 3 HP',
      'Кожна 3-тя гантель дає крит −6 кг',
    ],
  },
  {
    id: 'ironCore', branch: 'strength', icon: 'shield', title: 'Залізне ядро', tag: 'Сила', maxLv: 3,
    desc: 'Посилює броню Залізного режиму',
    levels: [
      'Залізний режим +0,55 с',
      'Хвиля на старті й фініші Залізного режиму',
      'Трощення перешкод скидає −2,5 кг',
    ],
  },
  {
    id: 'heavyArmor', branch: 'strength', icon: 'heart', title: 'Стальний запас', tag: 'Сила', maxLv: 3,
    desc: 'Разова броня й захист від тренера',
    levels: [
      '+1 серце один раз (у межах ліміту кола)',
      'Тренер відстає на 25% повільніше при помилках',
      'Штраф наближення тренера −40%',
    ],
  },
  // Гілка: Фарм (Greed)
  {
    id: 'broccoliMagnet', branch: 'greed', icon: 'magnet', title: 'Магніт-броколі', tag: 'Фарм', maxLv: 3,
    desc: 'Притягує корисну їжу поруч',
    levels: [
      'Постійний магніт 14 м на корисне',
      'Радіус 19 м + працює в повітрі',
      'Корисне дає ×1,35 кг у радіусі магніту',
    ],
  },
  {
    id: 'riskX2', branch: 'greed', icon: 'flame', title: 'Ризик ×2', tag: 'Фарм', maxLv: 3,
    desc: 'Більший бонус за ризик і вищий штраф',
    levels: [
      'Увороти й парі ×1,5 · фастфуд +30%',
      'Увороти й парі ×2,0 · фастфуд +45%',
      'Увороти й парі ×2,5 · фастфуд +60%',
    ],
  },
  {
    id: 'bountyHunter', branch: 'greed', icon: 'crown', title: 'Мисливець за босами', tag: 'Фарм', maxLv: 3,
    desc: 'Вища нагорода за босів і небесні стрічки',
    levels: [
      'Нагорода за боса +30%',
      'Нагорода за боса +60% + бонус ранця',
      'Нагорода за боса +100% + турбо-стрічка',
    ],
  },
];

// Контракти високого Експресу (коли всі 9 навичок на Lv 3) — БЕЗ безсмертя і без 100% ульти!
export const OVERDRIVE_CONTRACT = {
  id: 'overdriveContract', branch: 'greed', icon: 'flame', title: 'Овердрайв', tag: 'Контракт', maxLv: 99,
  desc: '+25% кг до кінця забігу, але темп +6%',
};
export const TACTICAL_CLEAR = {
  id: 'tacticalClear', branch: 'strength', icon: 'bolt', title: 'Тактичний скид', tag: 'Контракт', maxLv: 99,
  desc: 'Відкидає тренера на максимум і миттєво −12 кг',
};

// Аліас для зворотної сумісності зі старими імпортами
export const EXPRESS_FUEL = TACTICAL_CLEAR;
export const PERK_MAP = Object.fromEntries([...PERKS, OVERDRIVE_CONTRACT, TACTICAL_CLEAR].map((p) => [p.id, p]));

function normalizeLevels(owned) {
  const out = {};
  if (!owned) return out;
  if (owned instanceof Map) {
    for (const [k, v] of owned.entries()) out[k] = Math.max(0, Math.floor(Number(v) || 0));
  } else if (owned instanceof Set) {
    for (const k of owned) out[k] = Math.max(out[k] || 0, 1);
  } else if (typeof owned === 'object') {
    for (const [k, v] of Object.entries(owned)) out[k] = Math.max(0, Math.floor(Number(v) || 0));
  }
  return out;
}

/** Підраховує вкладені очки в кожній гілці та відкриті синергії (>= 3 очок у гілці). */
export function computeBuildSynergies(perkLevels) {
  const lv = normalizeLevels(perkLevels);
  const points = { agility: 0, strength: 0, greed: 0 };
  for (const p of PERKS) {
    if (lv[p.id] > 0) points[p.branch] += Math.min(p.maxLv, lv[p.id]);
  }
  const active = Object.keys(BRANCHES).filter((b) => points[b] >= 3);
  return { points, active };
}

/**
 * Детермінований вибір 2 карток після перемоги над босом (новий скіл або апгрейд до Lv 3).
 * Коли всі 9 скілів на Lv 3 — видає два ризиковані контракти без безсмертя.
 */
export function pickPerkPair(seed, bossIdx, owned = {}) {
  const r = rng((Number(seed) || 1) * 97 + (Number(bossIdx) || 1) * 313 + 17);
  const lv = normalizeLevels(owned);

  const candidates = PERKS
    .filter((p) => (lv[p.id] || 0) < p.maxLv)
    .map((p) => {
      const nextLv = (lv[p.id] || 0) + 1;
      return { ...p, nextLv, isUpgrade: nextLv > 1, desc: p.levels[nextLv - 1] || p.desc };
    });

  if (candidates.length >= 2) {
    // Віддаємо легкий пріоритет різним гілкам, щоб гравець бачив вибір стилю білду
    const aIdx = r.int(candidates.length);
    const a = candidates[aIdx];
    const diffBranch = candidates.filter((c) => c.id !== a.id && c.branch !== a.branch);
    const pool = diffBranch.length ? diffBranch : candidates.filter((c) => c.id !== a.id);
    const b = pool[r.int(pool.length)];
    return [a, b];
  }

  if (candidates.length === 1) {
    return [candidates[0], TACTICAL_CLEAR];
  }

  return [OVERDRIVE_CONTRACT, TACTICAL_CLEAR];
}

export const SKINS = [
  { id: 'default', name: 'Класик', hint: 'Базова форма Кирила', test: () => true },
  { id: 'christmas', name: 'Різдво', hint: '1 забіг у Різдвяному експресі', test: (d) => d.runs >= 1 },
  { id: 'neon', name: 'Неон', hint: 'Здолай 1 боса', test: (d) => d.bossesTotal >= 1 },
  { id: 'gold', name: 'Золото', hint: '3 боси за один забіг', test: (d) => d.maxBosses >= 3 },
  { id: 'tarpan_night', name: 'Тарпан', hint: '500 кг скинуто сумарно', test: (d) => d.totalKg >= 500 },
  { id: 'vip_gold', name: 'VIP Золото', hint: 'Ексклюзив · донат від 1 000 ₴', donor: 'vip', test: (d) => tierAtLeast(d.donorTier, 'vip') },
  { id: 'tarpan_prime', name: 'Прайм', hint: 'Супер-скін · донат від 2 000 ₴', donor: 'legend', test: (d) => tierAtLeast(d.donorTier, 'legend') },
];

const DEPOT_KEY = 'zk:depot';
const DEFAULT_DEPOT = () => ({ totalKg: 0, bossesTotal: 0, maxBosses: 0, parriesTotal: 0, runs: 0, skin: 'default', donorTier: null });

function readStore() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return JSON.parse(localStorage.getItem(DEPOT_KEY));
  } catch {
    return null;
  }
}

function writeStore(v) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(DEPOT_KEY, JSON.stringify(v));
  } catch { /* приватний режим */ }
}

export function loadDepot() {
  const raw = readStore();
  const base = DEFAULT_DEPOT();
  if (!raw || typeof raw !== 'object') return base;
  const depot = {
    totalKg: Math.max(0, Number(raw.totalKg) || 0),
    bossesTotal: Math.max(0, Number(raw.bossesTotal) || 0),
    maxBosses: Math.max(0, Number(raw.maxBosses) || 0),
    parriesTotal: Math.max(0, Number(raw.parriesTotal) || 0),
    runs: Math.max(0, Number(raw.runs) || 0),
    donorTier: typeof raw.donorTier === 'string' && raw.donorTier in TIER_RANK ? raw.donorTier : null,
    skin: typeof raw.skin === 'string' && SKINS.some((s) => s.id === raw.skin) ? raw.skin : 'default',
  };
  const activeSkin = SKINS.find((s) => s.id === depot.skin);
  if (!activeSkin || !isSkinUnlocked(activeSkin, depot)) depot.skin = 'default';
  return depot;
}

export function setDonorTier(tier) {
  const depot = loadDepot();
  if (!tier || !(tier in TIER_RANK)) return depot;
  if ((TIER_RANK[tier] || 0) > (TIER_RANK[depot.donorTier] || 0)) {
    depot.donorTier = tier;
    writeStore(depot);
  }
  return depot;
}

export function isSkinUnlocked(skin, depot) {
  const s = typeof skin === 'string' ? SKINS.find((x) => x.id === skin) : skin;
  if (!s) return false;
  return !!s.test(depot || DEFAULT_DEPOT());
}

export function setEquippedSkin(id) {
  const depot = loadDepot();
  const s = SKINS.find((x) => x.id === id);
  if (!s || !isSkinUnlocked(s, depot)) return depot;
  depot.skin = id;
  writeStore(depot);
  return depot;
}

export function saveDepotRun(result) {
  const depot = loadDepot();
  const before = new Set(SKINS.filter((s) => isSkinUnlocked(s, depot)).map((s) => s.id));
  const lost = Math.max(0, Number(result?.kg) || 0);
  const bosses = Math.max(0, Number(result?.stats?.bosses) || 0);
  const parries = Math.max(0, Number(result?.stats?.parries) || 0);

  depot.runs += 1;
  depot.totalKg = Math.round((depot.totalKg + lost) * 10) / 10;
  depot.bossesTotal += bosses;
  depot.maxBosses = Math.max(depot.maxBosses, bosses);
  depot.parriesTotal += parries;
  writeStore(depot);

  const newlyUnlocked = SKINS.filter((s) => !before.has(s.id) && isSkinUnlocked(s, depot));
  return { depot, newlyUnlocked };
}
