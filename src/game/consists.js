// Составы из моделей парка. Голова состава — в +Z (z = 0), вагоны уходят в −Z. Сцепка: торцы вагонов + зазор.
// Каталог моделей и серий — docs/TRAINS.md; контракт с раннером — docs/GAME.md, «Контракт мира».
import { Group } from 'three';

export const GAP = 0.55; // зазор между торцами кузовов (сцепки и переходы его закрывают)
const F = (name) => ({ name, flip: true });

/** Готовые составы (витрина, главная, катсцены). Старые ключи и имена узлов сохранены — S4-раннер их использует. */
export const CONSISTS = {
  tarpan: ['tarpan_head', 'tarpan_car', 'tarpan_car', F('tarpan_head')],
  er: ['elektrychka_head', 'elektrychka_car', 'elektrychka_car', F('elektrychka_head')], // = ЕР9
  passenger: ['loco_electric', 'coach', 'coach', 'coach'],                                // = ЧС4 + купе
  freight: ['loco_diesel', 'boxcar', 'tank', 'flatcar', 'boxcar'],                         // = ЧМЕ3
  // новые серии
  intercity: ['hrcs2_head', 'hrcs2_car', F('hrcs2_head')],
  ej675: ['ej675_head', 'ej675_car', F('ej675_head')],
  chs2: ['chs2', 'kupe', 'plats', 'kupe'],
  chs8: ['chs8', F('chs8'), 'kupe', 'kupe', 'plats'],
  vl80: ['vl80', F('vl80'), 'gondola', 'hopper', 'gondola'],
  te116: ['te116', F('te116'), 'tank', 'tank', 'hopper', 'boxcar'],
  shunter: ['chme3', 'tank', 'gondola'],
};

/** Модели, которым раннер держит пулы инстансов, и размер пулов (сколько копий одновременно в 170 м трассы). */
export const POOL_CAP = {
  tarpan_head: 6, tarpan_car: 8, er9_head: 8, er9_car: 8, hrcs2_head: 4, hrcs2_car: 4, ej675_head: 4, ej675_car: 4,
  chs4: 6, chs2: 4, chs8: 6, vl80: 6, te116: 6, chme3: 6,
  kupe: 16, plats: 12, boxcar: 12, hopper: 12, gondola: 10, tank: 10, flatcar: 12,
};
export const TRAIN_MODELS = Object.keys(POOL_CAP);

/** Составы-препятствия: roof — по крышам бегут (все вагоны с ровной крышей 3,57), deck — высота настила для запрыгивания. */
export const RAKES = {
  // по крышам (заезд по рампе)
  coaches: { list: ['kupe', 'kupe', 'plats'], roof: true },
  plats: { list: ['plats', 'plats', 'kupe'], roof: true },
  boxes: { list: ['boxcar', 'boxcar', 'hopper'], roof: true },
  hoppers: { list: ['hopper', 'hopper', 'hopper'], roof: true },
  mixedRoof: { list: ['kupe', 'boxcar', 'hopper'], roof: true },
  // глухие: обойти по соседней колее
  tarpan: { list: ['tarpan_head', 'tarpan_car', F('tarpan_head')], roof: false },
  er: { list: ['er9_head', 'er9_car', 'er9_car', F('er9_head')], roof: false },
  erShort: { list: ['er9_head', F('er9_head')], roof: false },
  intercity: { list: CONSISTS.intercity, roof: false },
  ej675: { list: CONSISTS.ej675, roof: false },
  passenger: { list: ['chs4', 'kupe', 'kupe', 'plats'], roof: false },
  passengerChs2: { list: ['chs2', 'kupe', 'plats'], roof: false },
  passengerChs8: { list: ['chs8', F('chs8'), 'kupe', 'kupe'], roof: false },
  freight: { list: ['te116', F('te116'), 'tank', 'hopper', 'boxcar'], roof: false },
  freightVl80: { list: ['vl80', F('vl80'), 'gondola', 'gondola'], roof: false },
  coal: { list: ['gondola', 'gondola', 'gondola'], roof: false },
  shunter: { list: ['chme3', 'tank', 'tank'], roof: false },
  locoPair: { list: ['vl80', F('vl80')], roof: false },
  flats: { list: ['flatcar', 'flatcar'], roof: false, deck: 1.62 }, // на пакеты шпал можно запрыгнуть
};
/** Какие составы годятся для какой роли (подсказка генератору; веса — на стороне раннера). */
export const RAKE_ROLES = {
  single: ['er', 'passenger', 'passengerChs2', 'freight', 'tarpan', 'erShort', 'shunter', 'intercity', 'ej675', 'coal'],
  double: ['er', 'passenger', 'passengerChs8', 'freight', 'freightVl80', 'locoPair', 'shunter'],
  roof: ['coaches', 'plats', 'boxes', 'hoppers', 'mixedRoof'],
  oncoming: ['er', 'tarpan', 'intercity', 'ej675', 'passenger', 'freight', 'erShort'],
  wall: ['freight', 'passenger', 'shunter', 'coal', 'freightVl80'],
};

/** Раскладка: [{ name, flip, z (центр вагона), length }], общая длина. */
export function layout(kit, list) {
  let cursor = 0;
  const cars = list.map((c) => {
    const name = typeof c === 'string' ? c : c.name;
    const flip = typeof c === 'object' && !!c.flip;
    const length = kit.models[name].extras.length;
    const car = { name, flip, length, z: cursor - length / 2 };
    cursor -= length + GAP;
    return car;
  });
  return { cars, length: -cursor - GAP };
}

/** Обычные меши (витрина, главная, катсцены S5). */
export function buildConsist(kit, list) {
  const { cars, length } = layout(kit, list);
  const object = new Group();
  for (const c of cars) {
    const m = kit.mesh(c.name);
    m.position.z = c.z;
    if (c.flip) m.rotation.y = Math.PI;
    object.add(m);
  }
  return { object, length, cars };
}
