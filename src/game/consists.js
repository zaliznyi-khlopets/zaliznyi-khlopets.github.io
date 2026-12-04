// Составы из моделей парка. Голова состава — в +Z (z = 0), вагоны уходят в −Z. Сцепка: торцы вагонов + зазор.
import { Group } from 'three';

export const GAP = 0.55; // зазор между торцами кузовов (сцепки и переходы его закрывают)

export const CONSISTS = {
  tarpan: ['tarpan_head', 'tarpan_car', 'tarpan_car', { name: 'tarpan_head', flip: true }],
  er: ['elektrychka_head', 'elektrychka_car', 'elektrychka_car', { name: 'elektrychka_head', flip: true }],
  passenger: ['loco_electric', 'coach', 'coach', 'coach'],
  freight: ['loco_diesel', 'boxcar', 'tank', 'flatcar', 'boxcar'],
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
