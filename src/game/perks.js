// Перки рогаліку після босів і мета-прогресія «Депо» (скіни за майстерність і донатні ексклюзиви без pay-to-win).
import { rng } from './rng.js';
import { tierAtLeast, TIER_RANK } from '../../supabase/functions/_shared/donate-route.js';

export const PERKS = [
  { id: 'doubleJump', icon: '⚡', title: 'Подвійний стрибок', desc: 'Другий стрибок у повітрі — діставай високі вагони й кулі', tag: 'Мобільність' },
  { id: 'broccoliMagnet', icon: '🧲', title: 'Магніт-броколі', desc: 'Постійно притягує корисну їжу з сусідніх колій', tag: 'Фарм ваги' },
  { id: 'turboDumbbell', icon: '🏋️', title: 'Турбо-гантеля', desc: 'Удар по босу зносить 2 HP замість 1 і спалює −4 кг', tag: 'Атака' },
  { id: 'ironShoulders', icon: '🛡️', title: 'Стальні плечі', desc: '«Залізна воля» заряджається ×2 швидше й триває 5 с', tag: 'Ульта' },
  { id: 'riskX2', icon: '🔥', title: 'Ризик ×2', desc: 'Увороти й парі дають ×2 до скидання, фастфуд б’є сильніше', tag: 'Хардкор' },
  { id: 'secondWind', icon: '❤️', title: 'Друге дихання', desc: '+1 серце прямо зараз і миттєве скидання −4 кг', tag: 'Виживання' },
];

export const EXPRESS_FUEL = {
  id: 'expressFuel', icon: '⚡', title: 'Повний заряд',
  desc: '100% «Залізної волі» + миттєві −5 кг', tag: 'Бонус',
};

export const PERK_MAP = Object.fromEntries([...PERKS, EXPRESS_FUEL].map((p) => [p.id, p]));

/**
 * Детермінований вибір пари перків після перемоги над босом (однаковий для всіх у «Рейсі дня»).
 */
export function pickPerkPair(seed, bossIdx, owned = new Set()) {
  const r = rng((Number(seed) || 1) * 97 + (Number(bossIdx) || 1) * 313 + 17);
  const ownedSet = owned instanceof Set ? owned : new Set(owned || []);
  const fresh = PERKS.filter((p) => !ownedSet.has(p.id));

  if (fresh.length >= 2) {
    const aIdx = r.int(fresh.length);
    const a = fresh[aIdx];
    const rest = fresh.filter((_, i) => i !== aIdx);
    const b = rest[r.int(rest.length)];
    return [a, b];
  }

  const secondWind = PERK_MAP.secondWind;
  if (fresh.length === 1) {
    const a = fresh[0];
    const b = a.id === 'secondWind' ? EXPRESS_FUEL : secondWind;
    return [a, b];
  }
  return [secondWind, EXPRESS_FUEL];
}

export const SKINS = [
  { id: 'default', name: 'Класик', hint: 'Базова форма Кирила', test: () => true },
  { id: 'christmas', name: 'Різдво', hint: '1 забіг у Різдвяному експресі', test: (d) => d.runs >= 1 },
  { id: 'neon', name: 'Неон', hint: 'Здолай 1 боса', test: (d) => d.bossesTotal >= 1 },
  { id: 'gold', name: 'Золото', hint: '3 боси за один забіг', test: (d) => d.maxBosses >= 3 },
  { id: 'tarpan_night', name: 'Тарпан', hint: '500 кг скинуто сумарно', test: (d) => d.totalKg >= 500 },
  { id: 'vip_gold', name: '★ VIP Золото', hint: 'Ексклюзив · донат від 1 000 ₴', donor: 'vip', test: (d) => tierAtLeast(d.donorTier, 'vip') },
  { id: 'tarpan_prime', name: '👑 Прайм', hint: 'Супер-скін · донат від 2 000 ₴', donor: 'legend', test: (d) => tierAtLeast(d.donorTier, 'legend') },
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
