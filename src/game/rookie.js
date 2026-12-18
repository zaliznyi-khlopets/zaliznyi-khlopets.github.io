// Режим новачка («Легкий старт») і перший інструктаж перед кожним босом (чистий ESM без DOM/Three для Node-тестів).
export const ROOKIE_RUNS = 3;
export const ROOKIE_PREF_KEY = 'zk:rookie';
export const BOSS_SEEN_KEY = 'zk:boss-seen';

export function resolveRookieEnabled({ runs = 0, pref = null } = {}) {
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return Math.max(0, Number(runs) || 0) < ROOKIE_RUNS;
}

export function rookieConfig(enabled) {
  if (enabled) {
    return {
      enabled: true,
      speedK: 0.88,
      expressSpeedK: 0.94,
      startHearts: 1,
      startCoachGap: 20,
      introEndGap: 14,
      coachPenK: 0.72,
      bossHpDelta: -1,
      bossCdK: 1.24,
      bossAmmoCd: 1.9,
      bossProjSpeedK: 0.84,
    };
  }
  return {
    enabled: false,
    speedK: 1,
    expressSpeedK: 1,
    startHearts: 0,
    startCoachGap: 16,
    introEndGap: 10,
    coachPenK: 1,
    bossHpDelta: 0,
    bossCdK: 1,
    bossAmmoCd: 2.45,
    bossProjSpeedK: 1,
  };
}

export function getBossGuide(id, { touch = true, winter = true } = {}) {
  const n = Number(id);
  if (n === 1) {
    return {
      id: 1,
      badge: 'БОС #1 · ХАРКІВ',
      title: 'Тренер на коліях',
      lead: 'Тренер вибіг назустріч і закидає фастфудом. Збий його HP до нуля!',
      bullets: [
        '🏋️ Лови гантелі на коліях — кожна знімає 1 HP босу',
        touch
          ? '⬇ Свайп вниз (ВІДБИВ), коли спалахне бірюзове кільце — відіб’єш бургер назад (−2 HP!)'
          : '⬇ Натисни ↓ або S (ВІДБИВ) у бірюзовому кільці — відіб’єш бургер назад (−2 HP!)',
        '↔ Перестрибуй і обходь фастфуд — червоні стрілки показують небезпечні колії',
      ],
    };
  }
  if (n === 2) {
    return {
      id: 2,
      badge: 'БОС #2 · ПОЛТАВА',
      title: winter ? 'Святковий Стіл-Буфет' : 'Потяг-Буфет',
      lead: 'Збий золоті замки з буфету, поки він не засипав олів’є та шаурмою',
      bullets: [
        '🏋️ Збирай гантелі — кожна збиває замок (−1 HP)',
        touch
          ? '⬇ Свайп вниз (ВІДБИВ) у бірюзовому кільці — повертаєш салат прямо в стіл (−2 HP!)'
          : '⬇ Натисни ↓ або S (ВІДБИВ) у бірюзовому кільці — повертаєш салат у стіл (−2 HP!)',
        '⚡ Повна «Залізна воля»? Тисни кнопку — розіб’єш усе без жодної шкоди',
      ],
    };
  }
  if (n === 3) {
    return {
      id: 3,
      badge: 'БОС #3 · КИЇВ',
      title: 'Суддя Антибонусу',
      lead: 'Попереду неонові ворота вибору — не потрап у червоний антибонус!',
      bullets: [
        '🟢 Залітай у ЗЕЛЕНІ ворота — мінус 3 кг і удар по босу',
        '🔴 Обходь ЧЕРВОНІ — тренер махає з хибної колії, щоб збити тебе',
        '🛡 «Залізна воля» пробиває навіть червоні ворота наскрізь',
      ],
    };
  }
  return null;
}

export function shouldShowBossGuide(bossId, seenIds = []) {
  const n = Number(bossId);
  if (!n) return false;
  const seen = Array.isArray(seenIds) ? seenIds.map(Number) : [];
  return !seen.includes(n);
}

export function readRookiePref() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const v = localStorage.getItem(ROOKIE_PREF_KEY);
    return v === 'on' || v === 'off' ? v : null;
  } catch {
    return null;
  }
}

export function writeRookiePref(pref) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (pref === 'on' || pref === 'off') localStorage.setItem(ROOKIE_PREF_KEY, pref);
    else localStorage.removeItem(ROOKIE_PREF_KEY);
  } catch { /* приватний режим */ }
}

export function readSeenBosses() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = JSON.parse(localStorage.getItem(BOSS_SEEN_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(Number).filter((x) => x >= 1 && x <= 3) : [];
  } catch {
    return [];
  }
}

export function markBossSeen(bossId) {
  const list = readSeenBosses();
  const n = Number(bossId);
  if (n >= 1 && n <= 3 && !list.includes(n)) list.push(n);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(BOSS_SEEN_KEY, JSON.stringify(list));
  } catch { /* приватний режим */ }
  return list;
}

export function resetSeenBosses() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(BOSS_SEEN_KEY);
  } catch { /* приватний режим */ }
  return [];
}
