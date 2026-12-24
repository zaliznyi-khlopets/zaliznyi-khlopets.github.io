// Генератор траси з бібліотеки блоків + перевірка прохідності. Без three.js: те саме біжить у node (tests/patterns.test.mjs).
//
// Траса будується цілком на reset (≈ 150 блоків, кілька мс) як план: перешкоди, бонуси, події. Раннер лише ставить
// на сцену те, що потрапило у видиму зону. Кожен блок після вставки проходить перевірку: на сітці 1 м
// (колія × «земля/дах») шукаємо, чи є шлях від старту до кінця блоку з урахуванням стрибка найважчого Кирила,
// підкату, зміни колії, рампи, падіння з даху, стрілок і зустрічних. Немає шляху — блок відкочується й береться інший.
// Рухомі перешкоди задані в «просторі гравця»: їхня позиція — функція пройденої відстані d, тож точка зустрічі
// не залежить від того, чи гравець спіткнувся чи прискорився.
import { rng } from './rng.js';
import { ROUTE, FINISH_AT } from './route.js';

// ---------------------------------------------------------------- фізика (спільна з runner.js)
export const PHYS = {
  G: 36,            // м/с²
  JUMP_V: 13,       // повний стрибок: вершина ≈ 2,35 м, у повітрі ≈ 0,72 с
  SHORT_VY: 7,      // коротке натискання: після висоти SHORT_AT швидкість зрізається до 7 м/с (вершина ≈ 1,4 м)
  SHORT_AT: 0.7,
  LANE_W: 22,       // жорсткість «пружини» зміни колії, рад/с (критичне згасання): ~0,2 с до колії
  ROOF: 3.57,       // дахи вагонів
  DECK: 1.62,       // платформи зі шпалами
  CLEAR: 0.8,       // мінімальна висота ніг над низькою перешкодою (світлофор, шлагбаум, дрезина)
};
export const speedAt = (d) => 12.2 + 13.8 * (1 - Math.exp(-d / 1450));
/** Важчий Кирило стрибає нижче й перебудовується повільніше: 90 кг → 1,04, 190 → 0,99, 250 → 0,92. */
export const heavyK = (kg) => Math.min(1.04, Math.max(0.9, 1.04 - (kg - 150) * 0.0012));
export function canLandOnTrain(top, y, prevY = y, margin = 0.85) {
  return top <= Math.max(y, prevY) + margin;
}
/** Перевіряє, чи відрізок [prevD, d] перетинає зону тригера [targetD - halfBack, targetD + halfFront]. */
export function didCrossTrigger(prevD, d, targetD, halfBack = 1.6, halfFront = 0.8) {
  const a = Math.min(prevD, d);
  const b = Math.max(prevD, d);
  return b >= targetD - halfBack && a <= targetD + halfFront;
}
export function isSideBlockedByTop(top, y, margin = 0.75) {
  return y < top - margin;
}
export function resolveJunkCollision({ boostT = 0, ironT = 0, jetpackT = 0 } = {}) {
  if (ironT > 0) return 'smash_iron';
  if (boostT > 0 || jetpackT > 0) return 'sweep_boost';
  return 'harm';
}

/** Розв'язання зіткнення з верхнім краєм тунелю, коли гравець біжить по даху потяга. */
export function resolveTunnelRoofCollision({ y = 0, slideT = 0, shieldT = 0, boostT = 0, jetpackT = 0, boardT = 0 } = {}) {
  if (jetpackT > 0 || boostT > 0) return 'clear';
  if (y <= PHYS.ROOF - 0.4) return 'clear';
  if (slideT > 0) return 'duck';
  if (boardT > 0) return 'board_save';
  if (shieldT > 0) return 'shield_save';
  return 'crash';
}

/** Ліміт сердець «Другого дихання» на колах Експресу (немає безсмертя на високих колах). */
export function expressHeartCap(lap = 0) {
  const l = Math.max(0, Math.floor(Number(lap) || 0));
  if (l >= 3) return 1;
  if (l >= 1) return 2;
  return 3;
}

/** Баланс ульти «Залізний режим»: тривалість, спадання заряду й перезарядка (lockout). */
export function ironWillTuning(lap = 0, ironCoreLv = 0) {
  const l = Math.max(0, Math.floor(Number(lap) || 0));
  const lv = Math.max(0, Math.min(3, Math.floor(Number(ironCoreLv) || 0)));
  return {
    duration: Math.max(2.6, +(3.8 + lv * 0.55 - Math.max(0, l - 2) * 0.18).toFixed(2)),
    chargeScale: Math.max(0.45, +(1 - Math.max(0, l - 1) * 0.1).toFixed(2)),
    lockoutSec: +(4.5 + Math.min(4, l * 0.6)).toFixed(2),
  };
}

/** Боковий вітер на мостах: свайп назустріч або підкат дає попутний порив, інакше здуває в безпечну сусідню колію або лише хитає (sway). */
export function resolveBridgeWind({
  windDir = 1,
  playerLane = 1,
  lastSwipeDir = 0,
  swipeAge = 9,
  slideT = 0,
  ironT = 0,
  jetpackT = 0,
  boardT = 0,
  shieldT = 0,
  nextLaneSafe = true,
} = {}) {
  const dir = windDir >= 0 ? 1 : -1;
  if (ironT > 0 || jetpackT > 0 || boardT > 0 || shieldT > 0) {
    return { outcome: 'immune', nextLane: playerLane, kgBonus: 0, willBonus: 0 };
  }
  if (slideT > 0 || (lastSwipeDir === -dir && swipeAge <= 1.5)) {
    return { outcome: 'slipstream', nextLane: playerLane, kgBonus: 2.5, willBonus: 12 };
  }
  const targetLane = Math.max(0, Math.min(2, playerLane + dir));
  if (targetLane !== playerLane && nextLaneSafe) {
    return { outcome: 'pushed', nextLane: targetLane, kgBonus: 0, willBonus: 0 };
  }
  return { outcome: 'sway', nextLane: playerLane, kgBonus: 0, willBonus: 0 };
}

/** «Ідеальна стрілка»: вчасний стрибок або свіжий свайп на стрілці дає ривок і бонус. */
export function resolvePowerSwitch({ jumping = false, swipeAge = 9, boosted = false } = {}) {
  if (boosted) return { outcome: 'none', kgBonus: 0, willBonus: 0, surgeSec: 0 };
  if (jumping || swipeAge <= 0.35) {
    return { outcome: 'perfect', kgBonus: 2.0, willBonus: 15, surgeSec: 1.8 };
  }
  return { outcome: 'switch', kgBonus: 0, willBonus: 0, surgeSec: 0 };
}

/** Подвійні «Ворота вибору»: зелений безпечний шлях або золотий ризик-маршрут. */
export function resolveChoiceGate(kind = 'safe', { hasBoard = false } = {}) {
  if (kind === 'risk') {
    return {
      kind: 'risk',
      kgBonus: 6.0,
      willBonus: 10,
      grant: hasBoard ? 'magnet' : 'board',
      grantSec: 6.0,
      surgeSec: 5.0,
      speedMult: 1.1,
    };
  }
  return {
    kind: 'safe',
    kgBonus: 3.0,
    willBonus: 20,
    grant: null,
    grantSec: 0,
    surgeSec: 0,
    speedMult: 1.0,
  };
}

/** Обрив мосту з трампліном: у повітрі / на ранці / на «Тарпані» дає чистий переліт і бонус. */
export function resolveBridgeGap({ y = 0, ironT = 0, jetpackT = 0, boostT = 0, boardT = 0, shieldT = 0 } = {}) {
  if (y >= 1.1 || jetpackT > 0 || boostT > 0) return { outcome: 'cleared', kgBonus: 4.0, willBonus: 20 };
  if (ironT > 0) return { outcome: 'iron_clear', kgBonus: 2.0, willBonus: 0 };
  if (boardT > 0) return { outcome: 'board_save', kgBonus: 0, willBonus: 0 };
  if (shieldT > 0) return { outcome: 'shield_save', kgBonus: 0, willBonus: 0 };
  return { outcome: 'crash', kgBonus: 0, willBonus: 0 };
}

/** Удар блискавки: поруч дає уворот, а в Залізній броні запускає «Перевантаження броні». */
export function resolveLightningStrike({
  playerLane = 1,
  strikeLane = 1,
  ironT = 0,
  jetpackT = 0,
  boostT = 0,
  boardT = 0,
  shieldT = 0,
} = {}) {
  if (playerLane !== strikeLane) {
    if (Math.abs(playerLane - strikeLane) === 1) {
      return { outcome: 'dodge', kgBonus: 1.5, willBonus: 10, ironExtend: 0 };
    }
    return { outcome: 'safe', kgBonus: 0, willBonus: 0, ironExtend: 0 };
  }
  if (ironT > 0) return { outcome: 'overload', kgBonus: 5.0, willBonus: 0, ironExtend: 2.0 };
  if (jetpackT > 0 || boostT > 0) return { outcome: 'safe', kgBonus: 0, willBonus: 0, ironExtend: 0 };
  if (boardT > 0) return { outcome: 'board_save', kgBonus: 0, willBonus: 0, ironExtend: 0 };
  if (shieldT > 0) return { outcome: 'shield_save', kgBonus: 0, willBonus: 0, ironExtend: 0 };
  return { outcome: 'zap', kgBonus: 0, willBonus: 0, ironExtend: 0 };
}

/** Паркур-комбо «Король дахів»: 3+ вагони підряд по дахах без спуску на землю. */
export function evalRoofKing(roofStreak = 0) {
  const streak = Math.max(0, Math.floor(Number(roofStreak) || 0));
  const active = streak >= 3;
  return { active, streak, kgBonusMult: active ? 1.5 : 1.0 };
}

export const MAX_RUN_KG = 50000;

/** Плавне ускладнення Експресу після 2-го кола (швидкість, частота й сила босів, помірний ріст множника кг). */
export function expressDifficulty(lap = 0, d = 0) {
  const l = Math.max(0, Math.floor(Number(lap) || 0));
  const baseRamp = Math.min(0.14, Math.max(0, ((Number(d) || 0) - 600) / 1800));
  const extra = Math.max(0, l - 2);
  return {
    lap: l,
    speedDiffK: l <= 2
      ? Math.min(1.45, 1 + baseRamp + l * 0.08)
      : Math.min(1.80, 1 + baseRamp + 0.16 + extra * 0.09),
    bossInterval: Math.max(520, 900 - extra * 75),
    bossHpBonus: Math.min(6, l),
    bossAttackMinCd: Math.max(0.72, 1.05 - extra * 0.07),
    bossGateMinCd: Math.max(0.62, 0.85 - extra * 0.05),
    bossProjSpeed: Math.min(38, 16 + l * 3.2),
    kgMult: l <= 0 ? 1 : 1 + Math.min(l, 4) * 0.25 + Math.max(0, l - 4) * 0.12,
  };
}
const K_MIN = heavyK(250);

/** Висота над стартом через t с після відриву; short — коротке натискання. */
export function arcH(t, V, short) {
  const { G, SHORT_AT, SHORT_VY } = PHYS;
  if (short && V * V > 2 * G * SHORT_AT) {
    const t1 = (V - Math.sqrt(V * V - 2 * G * SHORT_AT)) / G, vy1 = V - G * t1;
    if (vy1 > SHORT_VY && t > t1) { const u = t - t1; return SHORT_AT + SHORT_VY * u - G * u * u / 2; }
  }
  return V * t - G * t * t / 2;
}

// ---------------------------------------------------------------- состави
export const CAR_LEN = { tarpan_head: 16, tarpan_car: 15, elektrychka_head: 14.5, elektrychka_car: 14, loco_electric: 14, loco_diesel: 11.5, coach: 16, boxcar: 12, tank: 11, flatcar: 12 };
export const CAR_GAP = 0.55;
const flipped = (name) => ({ name, flip: true });
export const RAKES = {
  coaches: { cars: ['coach', 'coach', 'coach'], roof: true },
  coaches2: { cars: ['coach', 'coach'], roof: true },
  boxes: { cars: ['boxcar', 'boxcar', 'boxcar'], roof: true },
  boxes2: { cars: ['boxcar', 'boxcar'], roof: true },
  mixedRoof: { cars: ['coach', 'boxcar', 'coach'], roof: true },
  tarpan: { cars: ['tarpan_head', 'tarpan_car', 'tarpan_car', flipped('tarpan_head')] },
  er: { cars: ['elektrychka_head', 'elektrychka_car', 'elektrychka_car', flipped('elektrychka_head')] },
  erShort: { cars: ['elektrychka_head', flipped('elektrychka_head')] },
  passenger: { cars: ['loco_electric', 'coach', 'coach', 'coach'] },
  freight: { cars: ['loco_diesel', 'boxcar', 'tank', 'flatcar', 'boxcar'] },
  shunter: { cars: ['loco_diesel', 'tank', 'tank'] },
  tanks: { cars: ['tank', 'tank', 'tank'] },
  loco: { cars: ['loco_diesel'] },
  locoPair: { cars: ['loco_electric', flipped('loco_electric')] },
  flats: { cars: ['flatcar', 'flatcar'], deck: true },
};
const carName = (c) => (typeof c === 'string' ? c : c.name);
export const carsLength = (cars, lens = CAR_LEN) => cars.reduce((s, c) => s + (lens[carName(c)] ?? 14), 0) + CAR_GAP * (cars.length - 1);
export const rakeLength = (rake, lens = CAR_LEN) => carsLength(RAKES[rake].cars, lens);

/**
 * Контракт S5-W (docs/GAME.md, «Контракт мира»): consists.RAKES { list, roof, deck } → наші ключі блоків.
 * Кожен ключ отримує варіанти тієї ж ролі (різні серії УЗ); генератор бере один із них.
 */
export function adoptRakes(W) {
  if (!W) return null;
  const v = (...ks) => ks.filter((k) => W[k]).map((k) => ({ cars: W[k].list, roof: !!W[k].roof, deck: !!W[k].deck }));
  const t = {
    coaches: v('coaches'), coaches2: v('plats'), boxes: v('boxes'), boxes2: v('hoppers'), mixedRoof: v('mixedRoof'),
    tarpan: v('tarpan'), er: v('er', 'intercity', 'ej675'), erShort: v('erShort'), passenger: v('passenger', 'passengerChs2', 'passengerChs8'),
    freight: v('freight', 'freightVl80'), shunter: v('shunter'), tanks: v('coal'), locoPair: v('locoPair'), flats: v('flats'),
    loco: [{ cars: ['chme3'] }],
  };
  for (const k of Object.keys(RAKES)) if (!t[k]?.length) t[k] = [RAKES[k]]; // чого нема в контракті — старий состав
  return t;
}

export const GOOD = ['water', 'broccoli', 'dumbbell'];
export const JUNK = ['soda', 'hotdog', 'burger', 'shawarma'];
export const POWERS = ['sneakers', 'tarpan', 'whistle', 'magnet', 'heart'];

// ---------------------------------------------------------------- растр і перевірка
// земля: що в колії на рівні ніг; дах: де є дах, по якому можна бігти; стеля: тунель (на даху не можна)
export const FREE = 0, JUMP = 1, SLIDE = 2, WALL = 3, DECK = 4, RAMP = 5;
const N = Math.ceil(FINISH_AT + 260);
// розкладка одного буфера: щоб відкат блоку був одним .set()
const OFF = { ground: 0, roof: 3 * N, res: 6 * N, sw: 9 * N, ceil: 12 * N, G: 13 * N, R: 16 * N };
const SIZE = 19 * N;

class Grid {
  constructor() {
    this.buf = new Uint8Array(SIZE);
    this.backup = new Uint8Array(SIZE);
    this.cut = 0; // з цієї клітини досяжність ще не порахована
  }
  g(l, i) { return this.buf[OFF.ground + l * N + i]; }
  roof(l, i) { return this.buf[OFF.roof + l * N + i]; }
  res(l, i) { return this.buf[OFF.res + l * N + i]; }
  ceil(i) { return this.buf[OFF.ceil + i]; }
  sw(l, i) { return this.buf[OFF.sw + l * N + i]; }
  reach(mode, l, i) { return this.buf[OFF[mode] + l * N + i]; }
  set(base, l, i, v) { if (i >= 0 && i < N) this.buf[base + l * N + i] = v; }
  /** Перешкода в колії: клітини [a, b] отримують код; зустріч двох різних — стіна (генератор цього уникає). */
  paint(l, a, b, code) {
    for (let i = Math.max(0, Math.floor(a)); i <= Math.min(N - 1, Math.ceil(b)); i++) {
      const k = OFF.ground + l * N + i, c = this.buf[k];
      this.buf[k] = c === FREE || c === code ? code : WALL;
    }
  }
  fill(base, l, a, b, v) { for (let i = Math.max(0, Math.floor(a)); i <= Math.min(N - 1, Math.ceil(b)); i++) this.buf[base + l * N + i] = v; }
  snapshot() { this.backup.set(this.buf); this.cutBak = this.cut; }
  rollback() { this.buf.set(this.backup); this.cut = this.cutBak; }

  /** Досяжність від клітини from до to (не включно). Перед from — уже пораховано. */
  solve(from, to) {
    const b = this.buf;
    from = Math.max(0, Math.floor(from)); to = Math.min(N - 1, Math.ceil(to));
    b.fill(0, OFF.G + 0 * N + from, OFF.G + 0 * N + to + 1); b.fill(0, OFF.G + 1 * N + from, OFF.G + 1 * N + to + 1); b.fill(0, OFF.G + 2 * N + from, OFF.G + 2 * N + to + 1);
    b.fill(0, OFF.R + 0 * N + from, OFF.R + 0 * N + to + 1); b.fill(0, OFF.R + 1 * N + from, OFF.R + 1 * N + to + 1); b.fill(0, OFF.R + 2 * N + from, OFF.R + 2 * N + to + 1);
    if (from === 0) b[OFF.G + 1 * N] = 1; // старт: середня колія
    const back = 26; // найдовший перехід (стрибок) — переходи, що стартують раніше, теж перераховуємо
    for (let i = Math.max(0, from - back); i < to; i++) {
      const v = speedAt(i);
      for (let l = 0; l < 3; l++) {
        if (b[OFF.G + l * N + i]) this.fromGround(l, i, v, from, to);
        if (b[OFF.R + l * N + i]) this.fromRoof(l, i, v, from, to);
      }
    }
    this.cut = Math.max(this.cut, to);
  }

  mark(mode, l, i, from, to) { if (i >= from && i <= to && i < N) this.buf[OFF[mode] + l * N + i] = 1; }

  fromGround(l, i, v, from, to) {
    const c = this.g(l, i);
    const s = this.sw(l, i);
    const S = Math.ceil(v * 0.25) + 1;            // зміна колії з реакцією
    if (s) { // стрілка: на землі колесо веде в іншу колію (перестрибнути — лишитись)
      const t = s - 1;
      if (this.laneFree(t, i, i + S)) this.mark('G', t, i + S, from, to);
    } else {
      // біг уперед
      const n = this.g(l, i + 1);
      if (n === FREE || n === SLIDE || n === RAMP || (n === DECK && c === DECK)) this.mark('G', l, i + 1, from, to);
      // рампа впирається в дах вагона
      if (c === RAMP && n === WALL && this.roof(l, i + 1) && !this.ceil(i + 1)) this.mark('R', l, i + 1, from, to);
      // зміна колії
      if (c !== DECK) {
        for (const t of [l - 1, l + 1]) if (t >= 0 && t < 3 && this.laneFree(t, i, i + S)) this.mark('G', t, i + S, from, to);
      } else {
        for (const t of [l - 1, l + 1]) if (t >= 0 && t < 3 && this.laneFree(t, i, i + S + 3)) this.mark('G', t, i + S + 3, from, to); // зіскок збоку
      }
    }
    // стрибок (із землі чи з платформи): гравець стрибає лише на повну висоту
    if (c === FREE || c === RAMP || c === DECK) this.jump(l, i, v, false, from, to);
  }

  jump(l, i, v, short, from, to) {
    const V = PHYS.JUMP_V * K_MIN;
    const base = this.g(l, i) === DECK ? PHYS.DECK : 0;
    if (base && this.ceil(i)) return; // з платформи в тунелі не стрибаємо — стеля
    for (let k = 1; k < 40; k++) {
      const h = base + arcH(k / v, V, short);
      const c = this.g(l, i + k);
      if (c === DECK) {
        if (base) { if (h <= PHYS.DECK + 0.02) { this.mark('G', l, i + k, from, to); return; } continue; }
        if (h >= PHYS.DECK - 0.62) this.mark('G', l, i + k, from, to); // застрибнув на платформу
        return;
      }
      if (h <= 0.02) { if (c === FREE || c === RAMP) this.mark('G', l, i + k, from, to); return; }
      if (c === WALL || c === SLIDE) return;
      if (c === JUMP && h < PHYS.CLEAR) return;
      if (c === RAMP) { this.mark('G', l, i + k, from, to); return; } // рампа «підхоплює»
    }
  }

  fromRoof(l, i, v, from, to) {
    const S = Math.ceil(v * 0.25) + 1, F = Math.ceil(v * 0.46) + 1;
    if (this.roof(l, i + 1)) { if (!this.ceil(i + 1)) this.mark('R', l, i + 1, from, to); }
    else if (this.laneFree(l, i + 3, i + F)) this.mark('G', l, i + F, from, to); // дах скінчився — падаємо
    for (const t of [l - 1, l + 1]) {
      if (t < 0 || t > 2) continue;
      let roofOk = true;
      for (let k = i; k <= i + S; k++) if (!this.roof(t, k) || this.ceil(k)) { roofOk = false; break; }
      if (roofOk) this.mark('R', t, i + S, from, to);
      if (this.laneFree(t, i, i + F)) this.mark('G', t, i + F, from, to);
    }
  }

  laneFree(l, a, b) {
    for (let k = a; k <= b; k++) { const c = this.g(l, k); if (c !== FREE && c !== RAMP) return false; if (this.sw(l, k) && k > a) return false; }
    return true;
  }

  /** Чи можна опинитись десь на клітині i (будь-яка колія, земля чи дах). */
  alive(i) { for (let l = 0; l < 3; l++) if (this.reach('G', l, i) || this.reach('R', l, i)) return true; return false; }

  /** Локальна перевірка виходу з платформи чи даху: стартуючи саме з (mode, lane, start), чи можна дожити до start + horizon. */
  canEscape(mode, lane, start, horizon = 34) {
    const W = horizon + 18;
    const end = Math.min(N - 2, start + horizon);
    if (end <= start) return true;
    const G = new Uint8Array(3 * W), R = new Uint8Array(3 * W);
    const mark = (m, l, i) => { const k = i - start; if (k >= 0 && k < W) (m === 'G' ? G : R)[l * W + k] = 1; };
    mark(mode, lane, start);
    for (let i = start; i < end; i++) {
      const k = i - start, v = speedAt(i);
      const S = Math.ceil(v * 0.25) + 1, F = Math.ceil(v * 0.46) + 1;
      for (let l = 0; l < 3; l++) {
        if (G[l * W + k]) {
          const c = this.g(l, i), s = this.sw(l, i);
          if (s) {
            const t = s - 1;
            if (this.laneFree(t, i, i + S)) mark('G', t, i + S);
          } else {
            const n = this.g(l, i + 1);
            if (n === FREE || n === SLIDE || n === RAMP || (n === DECK && c === DECK)) mark('G', l, i + 1);
            if (c === RAMP && n === WALL && this.roof(l, i + 1) && !this.ceil(i + 1)) mark('R', l, i + 1);
            const extra = c === DECK ? 3 : 0;
            for (const t of [l - 1, l + 1]) if (t >= 0 && t < 3 && this.laneFree(t, i, i + S + extra)) mark('G', t, i + S + extra);
          }
          if (c === FREE || c === RAMP || c === DECK) {
            const V = PHYS.JUMP_V * K_MIN, base = c === DECK ? PHYS.DECK : 0;
            if (!(base && this.ceil(i))) {
              for (let j = 1; j < 40; j++) {
                const h = base + arcH(j / v, V, false), g2 = this.g(l, i + j);
                if (g2 === DECK) {
                  if (base) { if (h <= PHYS.DECK + 0.02) { mark('G', l, i + j); break; } continue; }
                  if (h >= PHYS.DECK - 0.62) mark('G', l, i + j);
                  break;
                }
                if (h <= 0.02) { if (g2 === FREE || g2 === RAMP) mark('G', l, i + j); break; }
                if (g2 === WALL || g2 === SLIDE) break;
                if (g2 === JUMP && h < PHYS.CLEAR) break;
                if (g2 === RAMP) { mark('G', l, i + j); break; }
              }
            }
          }
        }
        if (R[l * W + k]) {
          if (this.roof(l, i + 1)) { if (!this.ceil(i + 1)) mark('R', l, i + 1); }
          else if (this.laneFree(l, i + 3, i + F)) mark('G', l, i + F);
          for (const t of [l - 1, l + 1]) {
            if (t < 0 || t > 2) continue;
            let roofOk = true;
            for (let j = i; j <= i + S; j++) if (!this.roof(t, j) || this.ceil(j)) { roofOk = false; break; }
            if (roofOk) mark('R', t, i + S);
            if (this.laneFree(t, i, i + F)) mark('G', t, i + F);
          }
        }
      }
    }
    // живий у межах [end - 6 .. end + 10] (гравець може бути в стрибку саме над end)
    for (let i = Math.max(start + 1, end - 6); i <= Math.min(start + W - 1, end + 10); i++) {
      const k = i - start;
      for (let l = 0; l < 3; l++) if (G[l * W + k] || R[l * W + k]) return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------- блоки
class Conflict extends Error {}

class Builder {
  constructor(track, r, lens, rakes) { this.T = track; this.r = r; this.lens = lens; this.rakes = rakes; this.grid = track.grid; this.ext = 0; }
  /** Варіант состава: без контракту S5-W — один (і жодного зайвого виклику ГПВЧ, траси «Рейсу дня» не зсуваються). */
  rake(key) { const vs = this.rakes?.[key]; return !vs ? RAKES[key] : vs.length > 1 ? this.r.pick(vs) : vs[0]; }
  touch(b) { this.ext = Math.max(this.ext, b); }
  /** Колія вільна на землі й не зарезервована рухомим составом. */
  free(l, a, b) {
    for (let i = Math.max(0, Math.floor(a)); i <= Math.min(N - 1, Math.ceil(b)); i++) {
      if (this.grid.g(l, i) !== FREE || this.grid.roof(l, i) || this.grid.res(l, i) || this.grid.sw(l, i)) return false;
    }
    return true;
  }
  freeLanes(a, b) { return [0, 1, 2].filter((l) => this.free(l, a, b)); }
  /** Випадкова колія, вільна на [a, b] (крім ex); немає — блок не влазить. */
  lane(a, b, ex = []) { const l = this.opt(a, b, ex); if (l < 0) throw new Conflict(); return l; }
  /** Те саме, але без вимоги: −1, якщо вільної нема (для ліній бонусів). */
  opt(a, b, ex = []) { const ls = this.freeLanes(a, b).filter((l) => !ex.includes(l)); return ls.length ? this.r.pick(ls) : -1; }
  need(l, a, b) { if (!this.free(l, a, b)) throw new Conflict(); }
  push(o) { this.T.obstacles.push(o); return o; }

  /** Стоїть состав. → довжина. */
  train(rake, lane, d) {
    const R = this.rake(rake), len = carsLength(R.cars, this.lens);
    this.need(lane, d - 1.5, d + len + 1.5);
    const top = R.deck ? PHYS.DECK : PHYS.ROOF;
    this.grid.paint(lane, d, d + len, R.deck ? DECK : WALL);
    if (R.roof) this.grid.fill(OFF.roof, lane, d + 0.5, d + len - 0.5, 1);
    this.push({ kind: 'train', rake, cars: R.cars, lane, d, len, top, runnable: !!(R.roof || R.deck), s: 0 });
    this.touch(d + len);
    return len;
  }

  /** Рухомий состав: s < 0 — назустріч, 0 < s < 1 — попутний повільніший; m — де зустрінеться з гравцем. */
  mover(rake, lane, m, s) {
    const R = this.rake(rake), len = carsLength(R.cars, this.lens);
    const pass = len / (1 - s);
    // скільки колії він «замітає» за видимий час: туди нічого не ставимо
    const dSpawn = m - 200 / (1 - s), fSpawn = m + (dSpawn - m) * s;
    const a = Math.min(fSpawn, m) - 2, b = Math.max(fSpawn, m) + len + 4;
    this.need(lane, a, b);
    this.grid.fill(OFF.res, lane, a, b, 1);
    this.grid.paint(lane, m, m + pass, WALL);
    this.push({ kind: 'train', rake, cars: R.cars, lane, d: m, len, top: PHYS.ROOF, runnable: false, s });
    this.touch(Math.max(b, m + pass));
    return pass;
  }

  /** Рампа на дах: верхній край там, де починається состав. */
  ramp(lane, dTrain) { // ставити після состава: колія перед ним має бути вільна
    this.need(lane, dTrain - 8, dTrain - 2);
    this.grid.paint(lane, dTrain - 7, dTrain - 1, RAMP);
    this.push({ kind: 'ramp', lane, d: dTrain - 7, len: 7, top: PHYS.ROOF, runnable: true, s: 0 });
  }

  small(kind, lane, d, code, len = 0.7, top = 1.06) {
    this.need(lane, d - 2, d + len + 2);
    this.grid.paint(lane, d, d + len, code);
    this.push({ kind, lane, d, len, top, runnable: false, s: 0 });
    this.touch(d + len);
  }
  signal(lane, d) { this.small('signal', lane, d, JUMP, 0.7, 1.06); }
  barrier(lane, d) { this.small('barrier', lane, d, JUMP, 0.4, 1.1); }
  beam(lane, d) { this.small('beam', lane, d, SLIDE, 0.4, 9); }
  /** Упор тупика — одразу перед составом (ставити після нього). */
  buffer(lane, d) {
    this.need(lane, d - 2, d + 1.4);
    this.grid.paint(lane, d, d + 1.4, WALL);
    this.push({ kind: 'buffer', lane, d, len: 1.4, top: 9, runnable: false, s: 0 });
  }

  /** Дрезина: низька, рухається (s < 0 назустріч, s > 0 попутна). Перестрибнути або обійти. */
  cart(lane, m, s) {
    const len = 2.4, pass = len / (1 - s);
    const dSpawn = m - 200 / (1 - s), fSpawn = m + (dSpawn - m) * s;
    const a = Math.min(fSpawn, m) - 2, b = Math.max(fSpawn, m) + len + 3;
    this.need(lane, a, b);
    this.grid.fill(OFF.res, lane, a, b, 1);
    this.grid.paint(lane, m, m + pass, JUMP);
    this.push({ kind: 'cart', lane, d: m, len, top: 1.25, runnable: false, s });
    this.touch(Math.max(b, m + pass));
  }

  /** Стрілка: на землі гравця веде з колії lane у колію to. */
  switch(lane, to, d) {
    this.need(lane, d - 3, d + 3); this.need(to, d - 2, d + 12);
    this.grid.set(OFF.sw, lane, Math.round(d), to + 1);
    this.push({ kind: 'switch', lane, to, d, len: 10, top: 0, runnable: false, s: 0 });
    this.touch(d + 10);
  }

  tunnel(d, len) {
    for (let i = Math.floor(d - 1); i <= Math.ceil(d + len); i++) this.grid.set(OFF.ceil, 0, i, 1);
    this.push({ kind: 'tunnel', lane: 1, d, len, top: 0, runnable: false, s: 0 });
    this.touch(d + len);
  }
  bridge(d, len) { this.push({ kind: 'bridge', lane: 1, d, len, top: 0, runnable: false, s: 0 }); this.touch(d + len); }

  event(d, id, title, text) { this.T.events.push({ d, id, title, text }); }

  // --- бонуси
  item(kind, lane, d, y = 0.6) {
    if (lane < 0 || d < 0 || d >= N - 1) return;
    const i = Math.round(d);
    const c = this.grid.g(lane, i);
    if (y < 1.2 && this.grid.res(lane, i)) return;                           // пройде рухомий состав
    if (y < PHYS.ROOF - 0.5 && (c === WALL || (c === DECK && y < 2))) return; // не всередині вагона
    if (y >= PHYS.ROOF - 0.5 && !this.grid.roof(lane, i)) return;
    this.T.items.push({ kind, lane, d, y });
  }
  line(kind, lane, d, n, step = 2.6) { for (let i = 0; i < n; i++) this.item(kind, lane, d + i * step); }
  goodLine(lane, d, n, t) {
    if (lane < 0) return;
    const r = this.r, junk = 0.06 + 0.2 * t;
    const k = r.chance(0.5) ? 'water' : 'broccoli';
    for (let i = 0; i < n; i++) {
      const bad = r.chance(junk);
      this.item(bad ? r.pick(JUNK) : i === n - 1 && r.chance(0.3) ? 'dumbbell' : k, lane, d + i * 2.6);
    }
  }
  /** Дуга над низькою перешкодою: зібрати можна тільки в стрибку. */
  arc(lane, d, t, junkP = 0) {
    for (let i = -2; i <= 2; i++) this.item(this.r.chance(junkP + 0.1 * t) && i !== 0 ? 'soda' : 'water', lane, d + i * 2.4, 0.9 + (1.6 - i * i * 0.32));
  }
  roofLine(lane, d, n) { for (let i = 0; i < n; i++) this.item(i % 3 === 1 ? 'dumbbell' : 'water', lane, d + i * 6, PHYS.ROOF + 0.7); }
}

// Кожен блок: (b, d, r, t) → на скільки метрів просунути «курсор». t — частка маршруту (0…1).
// w — вага, min — з якої частки маршруту з'являється, seg — множник ваги на перегонах [депо, час пік, ремонт], hard — 0…3.
// Колії блок бере через b.lane(від, до, крім) — лише вільні на цьому відрізку (попередній довгий состав ще може стояти).
const L3 = [0, 1, 2];
const TRAINS_LONG = ['er', 'passenger', 'freight', 'tarpan'];
export const BLOCKS = {
  // --- состави, що стоять
  train1: { w: 3, min: 0, hard: 1, fn(b, d, r, t) {
    const rake = r.pick(['er', 'passenger', 'freight', 'tarpan', 'erShort', 'shunter', 'tanks']);
    const lane = b.lane(d - 2, d + 60), len = b.train(rake, lane, d);
    b.goodLine(b.opt(d + 4, d + 18, [lane]), d + 4, 5, t);
    return Math.min(len, 24);
  } },
  train2: { w: 2.2, min: 0.06, hard: 2, seg: [1, 1.6, 1], fn(b, d, r, t) {
    const keep = b.lane(d - 2, d + 70); let len = 0;
    for (const l of L3) if (l !== keep) len = Math.max(len, b.train(r.pick(['er', 'passenger', 'freight', 'locoPair', 'shunter', 'tanks']), l, d + r.int(3) * 2));
    if (r.chance(0.25 + 0.3 * t)) { b.goodLine(keep, d - 6, 2, t); b.item(r.pick(JUNK), keep, d + 8); b.goodLine(keep, d + 14, 3, t); } // спокуса
    else b.goodLine(keep, d, 6, t);
    return Math.min(len, 30);
  } },
  stagger: { w: 1.6, min: 0.18, hard: 2, seg: [1, 1.5, 1], fn(b, d, r) {
    // «змійка»: короткі локомотиви по черзі в середній і крайній колії, друга крайня закрита електричкою
    const C = r.chance(0.5) ? 0 : 2, A = 1, B = 2 - C;
    b.train('loco', A, d); b.train('erShort', C, d + 6); b.train('loco', B, d + 22); b.train('loco', A, d + 44);
    b.line('broccoli', A, d + 14, 3); b.line('water', B, d + 36, 3);
    return 58;
  } },
  freightYard: { w: 1.2, min: 0.04, hard: 2, seg: [2.2, 0.6, 0.8], fn(b, d, r, t) {
    // довгі вантажні у двох крайніх коліях, середня — коридор з бонусами і світлофором
    const [a, c] = r.chance(0.5) ? [0, 2] : [2, 0];
    b.train('freight', a, d); b.train(r.pick(['freight', 'tanks', 'shunter']), c, d + 8);
    b.goodLine(1, d + 2, 4, t);
    if (t > 0.15) { b.signal(1, d + 26); b.arc(1, d + 26, t); }
    return 40;
  } },
  // --- дахи
  roof: { w: 1.8, min: 0.02, hard: 1, seg: [1.4, 1, 0.8], fn(b, d, r, t) {
    const lane = b.lane(d - 10, d + 52), rake = r.pick(['coaches', 'boxes', 'mixedRoof']);
    const len = b.train(rake, lane, d); b.ramp(lane, d);
    b.roofLine(lane, d + 6, Math.floor(len / 6) - 1);
    if (t > 0.15 && r.chance(0.6)) { const o = b.freeLanes(d + 8, d + 80).filter((l) => l !== lane); if (o.length === 2) b.train(r.pick(['freight', 'er']), r.pick(o), d + 10); }
    return 20;
  } },
  roofHop: { w: 1.3, min: 0.22, hard: 2, seg: [1.5, 1, 0.8], fn(b, d, r) {
    // два дахові состави поруч зі зсувом: перестрибнути з даху на дах — і далі нагорі
    const a = r.chance(0.5) ? 0 : 2, c = 1;
    const l1 = b.train('coaches', a, d); b.ramp(a, d);
    const l2 = b.train(r.pick(['boxes', 'mixedRoof']), c, d + l1 - 18);
    b.roofLine(a, d + 6, 5); b.roofLine(c, d + l1 - 10, Math.floor(l2 / 6) - 2);
    b.goodLine(2 - a, d + 10, 6, 0);
    return 34;
  } },
  wall: { w: 1.3, min: 0.45, hard: 3, seg: [1.3, 1, 1], fn(b, d, r) {
    // стіна з трьох составів, лише в одній колії рампа: єдиний шлях — нагору
    const up = r.int(3);
    for (const l of L3) {
      if (l === up) { b.train(r.pick(['coaches', 'boxes']), l, d); b.ramp(l, d); }
      else b.train(r.pick(['freight', 'passenger', 'shunter', 'tanks']), l, d + 7);
    }
    b.roofLine(up, d + 8, 5);
    return 36;
  } },
  flat: { w: 1.3, min: 0.06, hard: 1, seg: [1.5, 1, 1], fn(b, d, r, t) {
    const lane = b.lane(d - 2, d + 26), len = b.train('flats', lane, d);
    for (let i = 0; i < 5; i++) b.item('broccoli', lane, d + 3 + i * 4, 2.3);
    const o = b.lane(d, d + 14, [lane]);
    if (r.chance(0.5) && b.free(o, d + 2, d + 66)) b.train(r.pick(['er', 'freight']), o, d + 4);
    else b.goodLine(o, d, 5, t);
    return len - 6;
  } },
  // --- світлофори, балки, шлагбауми
  dwarf: { w: 2, min: 0, hard: 1, seg: [1.3, 1, 1], fn(b, d, r, t) {
    const l = b.lane(d - 16, d + 4); b.signal(l, d); b.arc(l, d, t);
    b.goodLine(b.opt(d - 6, d + 4, [l]), d - 6, 4, t);
    return 8;
  } },
  dwarfRow: { w: 1.4, min: 0.1, hard: 1, fn(b, d, r, t) {
    const skip = r.chance(0.4 + t * 0.4) ? -1 : r.int(3);
    for (const l of L3) if (l !== skip) { b.signal(l, d); b.arc(l, d, t); }
    return 8;
  } },
  dwarfSlalom: { w: 1.1, min: 0.28, hard: 2, fn(b, d, r) {
    const seq = r.chance(0.5) ? [0, 1, 2, 1] : [2, 1, 0, 1];
    seq.forEach((l, i) => b.signal(l, d + i * 18));
    b.line('water', seq[1], d + 2, 3); b.line('broccoli', seq[3], d + 38, 3);
    return 62;
  } },
  beam: { w: 1.7, min: 0.04, hard: 1, seg: [1, 1, 1.6], fn(b, d, r, t) {
    const l = b.lane(d - 16, d + 3); b.beam(l, d);
    b.item('broccoli', l, d, 0.45);
    b.goodLine(b.opt(d - 4, d + 6, [l]), d - 4, 4, t);
    return 6;
  } },
  beamAll: { w: 1.3, min: 0.12, hard: 1, seg: [1, 1.2, 1.6], fn(b, d, r) {
    for (const l of L3) b.beam(l, d);
    b.item('broccoli', r.int(3), d, 0.45);
    return 6;
  } },
  beamSignal: { w: 1.1, min: 0.36, hard: 3, seg: [1, 1, 1.6], fn(b, d, r, t) {
    // підкат, а за ним світлофор: дві різні дії в одній колії, бічні — закриті
    const keep = b.lane(d - 2, d + 40);
    for (const l of L3) if (l !== keep) b.train(r.pick(['er', 'freight', 'passenger']), l, d - 4);
    b.beam(keep, d + 4); b.signal(keep, d + 24); b.arc(keep, d + 24, t, 0.1);
    return 40;
  } },
  barrier: { w: 1.5, min: 0.05, hard: 1, seg: [0.8, 1, 1.6], fn(b, d, r, t) {
    const lanes = b.freeLanes(d - 3, d + 3);
    const pick = r.chance(0.5) ? [r.pick(lanes)] : lanes.filter((l) => l !== r.pick(lanes));
    if (!pick.length || pick[0] === undefined) throw new Conflict();
    for (const l of pick) { b.barrier(l, d); b.arc(l, d, t); }
    return 8;
  } },
  crossing: { w: 1.2, min: 0.2, hard: 2, seg: [0.6, 1, 1.8], fn(b, d, r, t) {
    // переїзд: шлагбауми через усі колії, за ним дрезина назустріч
    for (const l of L3) b.barrier(l, d);
    b.line('water', r.int(3), d - 5, 4);
    const l = b.lane(d + 26, d + 110); b.cart(l, d + 30, -0.45);
    b.goodLine(b.opt(d + 26, d + 40, [l]), d + 26, 4, t);
    return 40;
  } },
  // --- рухоме
  oncoming: { w: 2.1, min: 0.08, hard: 2, seg: [0.7, 2, 1], fn(b, d, r, t) {
    const l = b.lane(d + 18, d + 140);
    b.mover(r.pick(['er', 'tarpan', 'passenger', 'freight', 'erShort']), l, d + 20, -(0.45 + 0.4 * t + r.range(0, 0.1)));
    b.goodLine(b.opt(d, d + 16, [l]), d, 6, t);
    return 26;
  } },
  oncomingPair: { w: 1.2, min: 0.35, hard: 3, seg: [0.5, 2.2, 1], fn(b, d, r, t) {
    const a = b.lane(d + 18, d + 150), c = b.lane(d + 58, d + 190, [a]);
    b.mover(r.pick(['er', 'erShort', 'tarpan']), a, d + 20, -(0.55 + 0.3 * t));
    b.mover(r.pick(['er', 'passenger']), c, d + 60, -(0.5 + 0.3 * t));
    b.goodLine(3 - a - c, d + 10, 6, t);
    return 70;
  } },
  squeeze: { w: 1.3, min: 0.3, hard: 3, seg: [0.8, 1.8, 1], fn(b, d, r, t) {
    // стоїть состав в одній колії, назустріч іде інший — лишається третя
    const a = b.lane(d - 2, d + 62), c = b.lane(d + 24, d + 150, [a]);
    b.train(r.pick(TRAINS_LONG), a, d);
    b.mover(r.pick(['er', 'erShort', 'tarpan']), c, d + 26, -(0.5 + 0.3 * t));
    b.goodLine(3 - a - c, d + 6, 7, t);
    return 40;
  } },
  slowTrain: { w: 1.1, min: 0.2, hard: 2, seg: [1.6, 1, 0.8], fn(b, d, r, t) {
    // маневровий повільно тягнеться попереду — наздоганяємо й обходимо
    const l = b.lane(d - 90, d + 80);
    b.mover(r.pick(['shunter', 'loco', 'tanks']), l, d + 30, 0.25 + r.range(0, 0.1));
    b.goodLine(b.opt(d + 20, d + 34, [l]), d + 20, 5, t);
    return 34;
  } },
  cart: { w: 1.5, min: 0.1, hard: 1, seg: [0.8, 1, 1.8], fn(b, d, r, t) {
    const l = b.lane(d + 18, d + 100); b.cart(l, d + 20, -(0.35 + 0.3 * t));
    b.goodLine(b.opt(d + 14, d + 26, [l]), d + 14, 4, t);
    return 26;
  } },
  cartChase: { w: 1.1, min: 0.16, hard: 2, seg: [0.8, 1, 1.8], fn(b, d, r, t) {
    const l = b.lane(d - 30, d + 32); b.cart(l, d + 24, 0.2);
    for (let i = -2; i <= 2; i++) b.item('dumbbell', l, d + 26 + i * 2.2, 1.0 + (1.4 - i * i * 0.3));
    b.goodLine(b.opt(d + 18, d + 30, [l]), d + 18, 4, t);
    return 32;
  } },
  // --- стрілки і тупики
  switchSave: { w: 1.1, min: 0.12, hard: 1, seg: [1, 1, 1.6], fn(b, d, r) {
    // крайня колія впирається в тупик зі составом; стрілка перед ним веде в середню
    const l = r.chance(0.5) ? 0 : 2;
    b.switch(l, 1, d); b.train(r.pick(['shunter', 'freight', 'loco']), l, d + 33); b.buffer(l, d + 30);
    b.line('broccoli', 1, d + 8, 5);
    return 40;
  } },
  deadEnd: { w: 1.4, min: 0, hard: 1, seg: [1.4, 1, 1], fn(b, d, r, t) {
    const l = b.lane(d - 3, d + 40);
    b.train(r.pick(['loco', 'shunter', 'freight', 'erShort']), l, d + 3); b.buffer(l, d);
    b.goodLine(b.opt(d - 6, d + 8, [l]), d - 6, 5, t);
    return 20;
  } },
  switchTrap: { w: 0.9, min: 0.4, hard: 3, seg: [1, 1, 1.5], fn(b, d, r, t) {
    // стрілка веде в колію з гантелями, але там далі світлофор; хто перестрибнув стрілку — лишається перед составом
    const l = 1, to = r.chance(0.5) ? 0 : 2, x = 2 - to;
    b.train(r.pick(['freight', 'er']), x, d - 10);
    b.switch(l, to, d); b.train(r.pick(['passenger', 'er']), l, d + 22);
    b.line('dumbbell', to, d + 10, 3, 3); b.signal(to, d + 34); b.arc(to, d + 34, t);
    return 44;
  } },
  doubleDead: { w: 1, min: 0.2, hard: 2, seg: [1.4, 1, 1.2], fn(b, d, r, t) {
    // два тупики драбинкою: спершу закрита одна колія, за 24 м — сусідня
    const a = b.lane(d - 3, d + 30), c = b.lane(d + 20, d + 54, [a]);
    b.train(r.pick(['loco', 'shunter']), a, d + 3); b.buffer(a, d);
    b.train(r.pick(['loco', 'erShort']), c, d + 27); b.buffer(c, d + 24);
    b.goodLine(3 - a - c, d - 4, 6, t);
    return 34;
  } },
  zigzag: { w: 1, min: 0.42, hard: 3, seg: [1, 1, 1.5], fn(b, d, r, t) {
    // балка, світлофор, балка в двох коліях по черзі, третя закрита составом
    const x = r.chance(0.5) ? 0 : 2, A = 1, B = 2 - x;
    b.train(r.pick(TRAINS_LONG), x, d - 6);
    b.beam(A, d); b.signal(B, d + 14); b.beam(A, d + 30); b.signal(B, d + 44);
    b.arc(B, d + 14, t); b.item('broccoli', A, d + 30, 0.45);
    return 52;
  } },
  cartTrain: { w: 1, min: 0.5, hard: 3, seg: [0.8, 1.4, 1.4], fn(b, d, r, t) {
    // дрезина назустріч у сусідній із зустрічним колії: або стрибок, або вбік — і не під потяг
    const a = b.lane(d + 18, d + 140), c = b.lane(d + 14, d + 110, [a]);
    b.mover(r.pick(['er', 'erShort']), a, d + 20, -(0.55 + 0.3 * t));
    b.cart(c, d + 18, -0.4);
    b.goodLine(3 - a - c, d + 4, 6, t);
    return 32;
  } },
  // --- спокуси і нагороди
  junkAlley: { w: 0.8, min: 0.12, hard: 1, fn(b, d, r, t) {
    // «Нічний ларьок»: пряма доріжка з бургерами — або важча колія з корисним
    const junkL = b.lane(d - 2, d + 26), goodL = b.lane(d + 4, d + 36, [junkL]);
    for (let i = 0; i < 8; i++) b.item(JUNK[(i + r.int(4)) % 4], junkL, d + i * 3);
    b.signal(goodL, d + 6); b.arc(goodL, d + 6, t); b.beam(goodL, d + 22); b.line('dumbbell', goodL, d + 28, 2, 3);
    b.event(d - 40, 'stall', 'Нічний ларьок', 'Бургери пахнуть. Тримайся!');
    return 36;
  } },
  slideJump: { w: 1.6, min: 0.22, hard: 3, seg: [0.9, 1.3, 1.6], fn(b, d, r, t) {
    const blockL = r.chance(0.5) ? 0 : 2, A = 1, B = 2 - blockL;
    b.train(r.pick(TRAINS_LONG), blockL, d - 2);
    b.beam(A, d); b.item('broccoli', A, d, 0.45);
    b.signal(A, d + 15); b.arc(A, d + 15, t);
    b.signal(B, d + 8);
    return 24;
  } },
  doubleOncoming: { w: 1.8, min: 0.36, hard: 3, seg: [0.7, 1.8, 1.2], fn(b, d, r, t) {
    const safe = b.lane(d + 2, d + 30);
    const ls = L3.filter((l) => l !== safe);
    b.mover('erShort', ls[0], d + 20, -(0.5 + 0.25 * t));
    b.mover('tarpan', ls[1], d + 38, -(0.55 + 0.25 * t));
    b.goodLine(safe, d + 4, 6, t);
    return 44;
  } },
  fastfoodBait: { w: 1.5, min: 0.14, hard: 2, seg: [1.1, 1.2, 1.1], fn(b, d, r, t) {
    const junkL = b.lane(d - 2, d + 20), goodL = b.lane(d + 2, d + 26, [junkL]);
    for (let i = 0; i < 3; i++) b.item(JUNK[(i + r.int(4)) % 4], junkL, d + 3 + i * 4.5);
    b.beam(goodL, d + 6); b.item('broccoli', goodL, d + 6, 0.45); b.line('dumbbell', goodL, d + 14, 2, 3);
    return 24;
  } },
  greenWave: { w: 0.7, min: 0.15, hard: 0, fn(b, d) {
    // «Зелена хвиля»: перепочинок із довгою лінією корисного
    const l = b.lane(d - 2, d + 32);
    for (let i = 0; i < 12; i++) b.item(i % 4 === 3 ? 'dumbbell' : 'broccoli', l, d + i * 2.6);
    b.event(d - 30, 'green', 'Зелена хвиля', 'Усі світлофори зелені: збирай!');
    return 34;
  } },
  // --- тунелі й мости
  tunnel: { w: 0.8, min: 0.14, hard: 2, seg: [0.8, 1.2, 1.2], once: 2, fn(b, d, r, t) {
    const len = 70 + r.int(3) * 10;
    b.tunnel(d, len);
    const l = b.lane(d + 14, d + 22); b.beam(l, d + 18);
    const s = b.lane(d + 36, d + 44, [l]); b.signal(s, d + 40); b.arc(s, d + 40, t);
    b.goodLine(3 - l - s, d + 10, 8, t);
    b.event(d - 50, 'tunnel', 'Тунель', 'Злазь із даху: стеля низька');
    return len + 4;
  } },
  bridge: { w: 0.7, min: 0.08, hard: 2, seg: [1, 1.2, 1], once: 2, fn(b, d, r, t) {
    const len = 80 + r.int(3) * 10;
    b.bridge(d, len);
    const l = b.lane(d + 28, d + 110); b.cart(l, d + 30, -0.4); b.goodLine(b.opt(d + 10, d + 32, [l]), d + 10, 8, t);
    if (t > 0.3) { const o = b.freeLanes(d + 68, d + 190).filter((x) => x !== l); if (o.length) b.mover('erShort', r.pick(o), d + 70, -0.5); }
    b.event(d - 40, 'bridge', 'Міст', 'Боковий вітер! Свайп назустріч або ↓');
    return len;
  } },
};

// перегони маршруту й їхній характер
// Характер перегону — за станцією, з якої він починається (маршрут може мінятися: S5-W додає станції).
// Індекс = позиція в масивах seg блоків: [депо, час пік, ремонт, степ].
export const SEGMENTS = [
  { id: 'depot', title: 'Нічне депо', text: 'Вантажні, дахи, маневрові' },
  { id: 'rush', title: 'Час пік', text: 'Зустрічні йдуть частіше' },
  { id: 'repair', title: 'Ремонт колії', text: 'Шлагбауми, дрезини, стрілки' },
  { id: 'steppe', title: 'Нічний степ', text: 'Довгі перегони, мости, попутні' },
];
const THEME_FROM = { 'Лозова': 0, 'Харків': 1, 'Полтава': 3, 'Київ': 2 };
export const segmentAt = (d) => { let k = 0; for (const s of ROUTE) if (s.at <= d) k = THEME_FROM[s.name] ?? 1; return k; };

// ---------------------------------------------------------------- траса
export class Track {
  constructor() { this.grid = new Grid(); this.obstacles = []; this.items = []; this.events = []; this.log = []; }
}

/**
 * Будує трасу на весь маршрут. lens — довжини вагонів з park.glb (за замовчуванням — таблиця вище).
 * → { obstacles[], items[], events[], log[], grid } — усе відсортоване за d.
 */
export function buildTrack(seed, { lens = CAR_LEN, rakes = null } = {}) {
  const r = rng(seed);
  const T = new Track();
  const grid = T.grid;
  const b = new Builder(T, r, lens, rakes);
  grid.solve(0, 80);
  const used = {}; let last = '', last2 = '', lastPower = -400, hardRun = 0;
  let d = 70;
  T.events.push({ d: 4, id: SEGMENTS[0].id, title: SEGMENTS[0].title, text: SEGMENTS[0].text });

  const commit = (from, ext) => {
    grid.solve(Math.max(0, Math.min(from - 30, grid.cut)), Math.min(N - 2, ext + 30));
    if (!grid.alive(Math.min(N - 2, Math.floor(ext + 28)))) return false;
    for (let k = Math.max(0, T.obstacles.length - 20); k < T.obstacles.length; k++) {
      const o = T.obstacles[k];
      if (!o.runnable) continue;
      const tail = Math.floor(o.d + o.len) - 1;
      if (tail >= FINISH_AT - 40) continue;
      if (!grid.canEscape(o.top === PHYS.DECK ? 'G' : 'R', o.lane, tail, 34)) return false;
    }
    return true;
  };
  const tryPlace = (fn) => {
    grid.snapshot();
    const nO = T.obstacles.length, nI = T.items.length, nE = T.events.length;
    b.ext = d;
    try {
      const adv = fn();
      if (commit(d, b.ext)) return adv;
    } catch (e) { if (!(e instanceof Conflict)) throw e; }
    grid.rollback(); T.obstacles.length = nO; T.items.length = nI; T.events.length = nE;
    return null;
  };

  while (d < FINISH_AT - 70) {
    const t = Math.min(1, d / FINISH_AT), seg = segmentAt(d), v = speedAt(d);
    // станція: перепочинок і частування, далі — новий перегін
    const st = ROUTE.find((s) => s.at > 0 && s.at < FINISH_AT && d > s.at - 100 && d < s.at + 40);
    if (st) {
      tryPlace(() => { b.line('broccoli', 1, st.at - 70, 6); b.line('water', r.int(2) ? 0 : 2, st.at - 40, 4); return 0; });
      if (st.name === 'Київ') tryPlace(() => { // Київ позаду — міст через Дніпро (на ньому теж перешкоди)
        b.bridge(st.at + 60, 130); b.event(st.at + 30, 'dnipro', 'Міст через Дніпро', 'Київ позаду, попереду світанок'); return 0;
      });
      const sg = SEGMENTS[segmentAt(st.at)];
      T.events.push({ d: st.at + 14, id: sg.id, title: sg.title, text: sg.text });
      d = st.at + 55; last = 'station'; continue;
    }
    // вибір блоку за вагою: перегін, складність, не підряд той самий, ліміт «once»
    const cands = Object.entries(BLOCKS).filter(([k, B]) => t >= B.min && k !== last && k !== last2 && (!B.once || (used[k] || 0) < B.once)
      && !(hardRun >= 2 && B.hard >= 3));
    let placed = null, name = '';
    for (let attempt = 0; attempt < 6 && placed === null; attempt++) {
      let sum = 0; for (const [k, B] of cands) sum += weightOf(B, seg, t, k);
      let x = r() * sum; name = cands[cands.length - 1][0];
      for (const [k, B] of cands) { if ((x -= weightOf(B, seg, t, k)) < 0) { name = k; break; } }
      const B = BLOCKS[name];
      if (attempt >= 3) d += 10; // попередній довгий состав ще стоїть — відступаємо
      placed = tryPlace(() => B.fn(b, d, r, t));
      if (placed === null) T.log.push({ d: Math.round(d), name, ok: false });
    }
    if (placed === null) { // нічого не влізло — перепочинок
      name = 'rest';
      placed = tryPlace(() => { b.goodLine(r.int(3), d, 5, t); return 14; }) ?? 14;
    }
    T.log.push({ d: Math.round(d), name, ok: true });
    used[name] = (used[name] || 0) + 1;
    const B = BLOCKS[name];
    hardRun = B && B.hard >= 2 ? hardRun + 1 : 0;
    last2 = last; last = name;
    // сила: раз на 440–600 м, у вільній колії одразу за блоком
    if (d - lastPower > 440 + r.int(160)) {
      const kind = pickPower(r, d, T);
      const at = d + placed + 6;
      const lanes = b.freeLanes(at - 3, at + 3);
      if (lanes.length) { tryPlace(() => { b.item(kind, r.pick(lanes), at, 0.9); return 0; }); lastPower = d; }
    }
    // пауза між блоками: час на реакцію, коротшає з дистанцією, після важких — довша
    const gap = v * (1.05 - 0.62 * t) * (B && B.hard >= 3 ? 1.15 : 1) + 3;
    d += placed + gap;
  }
  // фінішна пряма до «Нового життя» — тільки корисне
  tryPlace(() => { b.line('water', 1, FINISH_AT - 50, 8); b.line('broccoli', 0, FINISH_AT - 40, 5); b.line('broccoli', 2, FINISH_AT - 40, 5); return 0; });
  grid.solve(Math.max(0, grid.cut - 40), N - 2);
  T.items = T.items.filter((it) => it.y >= 1.2 || !grid.res(it.lane, Math.round(it.d))); // рухомі состави їх би проїхали
  const byD = (a, c) => a.d - c.d;
  T.obstacles.sort(byD); T.items.sort(byD); T.events.sort(byD);
  T.obstacles.forEach((o, i) => { o.id = i; });
  return T;
}

const STEPPE = { bridge: 2, oncoming: 1.4, slowTrain: 1.6, flat: 1.4, cart: 1.2, freightYard: 1.2 };
const weightOf = (B, seg, t, name) => B.w * (seg === 3 ? STEPPE[name] ?? 1 : B.seg ? B.seg[seg] : 1) * (B.hard >= 3 ? 0.6 + 0.8 * t : 1);

function pickPower(r, d, T) {
  const hasHeart = T.items.some((i) => i.kind === 'heart');
  const W = [['sneakers', 3], ['tarpan', d > 450 ? 2.4 : 0], ['whistle', d > 300 ? 1.6 : 0], ['magnet', 1.8], ['heart', d > 1100 && !hasHeart ? 1.2 : 0]];
  let sum = 0; for (const [, w] of W) sum += w;
  let x = r() * sum;
  for (const [k, w] of W) if ((x -= w) < 0) return k;
  return 'sneakers';
}

/** Повна перевірка вже побудованої траси (для тестів): фініш досяжний, і нема відрізка 40 м, де гравець ніде не стоїть на ногах
 * (над рядом світлофорів він у повітрі — це нормально). → початок «мертвого» відрізка або -1. */
export function deadCell(T) {
  let lastAlive = 0;
  for (let i = 0; i <= FINISH_AT; i++) {
    if (T.grid.alive(i)) lastAlive = i;
    else if (i - lastAlive > 40) return lastAlive;
  }
  return T.grid.alive(FINISH_AT) ? -1 : FINISH_AT;
}

/** Перевірка пасток-тупиків: спуск з кожної платформи чи даху має вихід щонайменше на 34 м уперед. → метр пастки або -1. */
export function trapCell(T) {
  for (const o of T.obstacles) {
    if (!o.runnable) continue;
    const tail = Math.floor(o.d + o.len) - 1;
    if (tail >= FINISH_AT - 40) continue;
    if (!T.grid.canEscape(o.top === PHYS.DECK ? 'G' : 'R', o.lane, tail, 34)) return tail;
  }
  return -1;
}

/** Випадковий seed для вільного забігу (не «Рейс дня»). */
export const randomSeed = () => 1 + Math.floor(Math.random() * 2147483646);
