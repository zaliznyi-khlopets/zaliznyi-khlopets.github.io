// Помощники, которые пишут код Forma-Pipe (https://github.com/wrong-nebula/forma, GPL-3.0; используем как инструмент,
// в репозиторий кладём только эти скрипты и итоговые GLB).
// Оси Forma: Z вверх, X — вперёд по ходу поезда, Y — влево. Метры. Головка рельса z = 0.
// Цвет — в имени материала: p_RRGGBB — краска (M_Paint), g_RRGGBB — свечение (M_Glow). build.mjs переводит их в вершинные цвета.

let uid = 0;
const BALL = 'def ball(r) = revolve([(0, 0 - r), (0.7071 * r, 0 - 0.7071 * r), (r, 0), (0.7071 * r, 0.7071 * r), (0, r)], segs=8)';
const n = (v) => (Math.abs(v) < 1e-6 ? 0 : +v.toFixed(4));
const pt = ([a, b]) => `(${n(a)},${n(b)})`;
export const poly = (pts) => `[${pts.map(pt).join(',')}]`;

/** Материал по цвету: paint('#1E4FA8'), glow('#FFC77A'). */
export const paint = (hex, rough = 0.6) => `mat("p_${hex.replace('#', '').toUpperCase()}", color=${rgb(hex)}, roughness=${rough})`;
export const glow = (hex) => `mat("g_${hex.replace('#', '').toUpperCase()}", color=${rgb(hex)}, emissive=${rgb(hex)})`;
function rgb(hex) {
  const v = parseInt(hex.replace('#', ''), 16);
  return `(${((v >> 16) & 255) / 255},${((v >> 8) & 255) / 255},${(v & 255) / 255})`.replace(/(\.\d{3})\d+/g, '$1');
}

/** Дуга точек (центр, радиус, углы в градусах). */
export function arc(cx, cy, r, a0, a1, seg = 4) {
  const out = [];
  for (let i = 0; i <= seg; i++) { const a = (a0 + (a1 - a0) * i / seg) * Math.PI / 180; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return out;
}

/** Прямоугольник со скруглёнными углами (против часовой). rs — радиусы [пн, пв, лв, лн] (правый-нижний и т.д.). */
export function rrect(x0, y0, x1, y1, rs = [0, 0, 0, 0], seg = 3) {
  const [r0, r1, r2, r3] = typeof rs === 'number' ? [rs, rs, rs, rs] : rs;
  return [
    ...(r0 ? arc(x1 - r0, y0 + r0, r0, -90, 0, seg) : [[x1, y0]]),
    ...(r1 ? arc(x1 - r1, y1 - r1, r1, 0, 90, seg) : [[x1, y1]]),
    ...(r2 ? arc(x0 + r2, y1 - r2, r2, 90, 180, seg) : [[x0, y1]]),
    ...(r3 ? arc(x0 + r3, y0 + r3, r3, 180, 270, seg) : [[x0, y0]]),
  ];
}

/** Поперечное сечение (u = y поперёк, v = z вверх), вытянутое вдоль X от x0 до x1. */
export const alongX = (sec, x0, x1) => `extrude2d(${poly(sec)}, ${n(x0)}, ${n(x1)}) | rot(90,0,0) | rot(0,0,90)`;
/** Боковой профиль (u = x вдоль, v = z), вытянутый поперёк по Y на ширину w. */
export const sideY = (prof, w) => `extrude2d(${poly(prof)}, ${n(-w / 2)}, ${n(w / 2)}) | rot(90,0,0)`;
/** План сверху (u = x, v = y), вытянутый по Z от z0 до z1. */
export const planZ = (plan, z0, z1) => `extrude2d(${poly(plan)}, ${n(z0)}, ${n(z1)})`;

/** Объём-коробка по границам (для paintBy). */
export const vbox = (x0, x1, y0, y1, z0, z1) => `box(${n(x1 - x0)},${n(y1 - y0)},${n(z1 - z0)}, at=(${n((x0 + x1) / 2)},${n((y0 + y1) / 2)},0), z0=${n(z0)})`;
/** Горизонтальный слой (полоса окраски) на всю длину. */
export const slab = (z0, z1) => vbox(-60, 60, -10, 10, z0, z1);
export const box = (sx, sy, sz, x, y, z0) => `box(${n(sx)},${n(sy)},${n(sz)}, at=(${n(x)},${n(y)},0), z0=${n(z0)})`;
export const cylY = (r, w, x, y, z, segs = 12) => `cyl(${n(r)}, ${n(w)}, segs=${segs}, axis=y, at=(${n(x)},${n(y)},${n(z)}))`;
export const cylX = (r, l, x, y, z, segs = 12) => `cyl(${n(r)}, ${n(l)}, segs=${segs}, axis=x, at=(${n(x)},${n(y)},${n(z)}))`;
export const cylZ = (r, h, x, y, z0, segs = 12) => `cyl(${n(r)}, ${n(h)}, segs=${segs}, at=(${n(x)},${n(y)},0), z0=${n(z0)})`;
export const tube = (pts, r) => `tube([${pts.map((p) => `(${p.map(n).join(',')})`).join(',')}], r=${n(r)})`;

/** Сборщик модели: накапливает строки Forma-Pipe. */
export class Model {
  constructor(name) { this.name = name; this.lines = []; }
  raw(s) { this.lines.push(s); return this; }
  /** Деталь со своим цветом. */
  part(expr, material) { const id = `p${uid++}`; this.lines.push(`${id} = ${expr} | ${material}`); return id; }
  /** Вспомогательное тело (не экспортируется). */
  tmp(expr) { const id = `_t${uid++}`; this.lines.push(`${id} = ${expr}`); return id; }
  /** Тело, нарезанное горизонтальными полосами окраски: bands = [[z0, z1, material], ...]. */
  bands(expr, bands) {
    const t = this.tmp(expr);
    for (const [z0, z1, m] of bands) this.part(`${t} | intersect(box(80, 20, ${n(z1 - z0)}, z0=${n(z0)}))`, m);
    return t;
  }
  /** Тело, нарезанное по X (например, лоб кабины другим цветом): cuts = [[x0, x1, material|bands], ...]. */
  zones(expr, cuts) {
    const t = this.tmp(expr);
    for (const [x0, x1, m] of cuts) {
      const zone = `${t} | intersect(box(${n(x1 - x0)}, 20, 20, at=(${n((x0 + x1) / 2)},0,0), z0=-1))`;
      if (Array.isArray(m)) this.bands(zone, m); else this.part(zone, m);
    }
    return t;
  }
  /** Окраска объёмами: тело делится на куски; первый подходящий объём забирает свой кусок, остаток — base.
   *  vols = [[volExpr, material], ...] (порядок = приоритет). Стыки кусков внутри тела — их не видно. */
  paintBy(expr, vols, base) {
    const t = this.tmp(expr);
    const taken = [];
    for (const [v, mat] of vols) {
      const vid = this.tmp(v);
      this.part(`${t} | intersect(${vid})${taken.map((o) => ` | cut(${o})`).join('')}`, mat);
      taken.push(vid);
    }
    this.part(`${t}${taken.map((o) => ` | cut(${o})`).join('')}`, base);
    return t;
  }
  // sphere() у Forma — густая UV-сфера; для low-poly подменяем её восьмигранным «шаром» из revolve
  code() { return `${BALL}\n${this.lines.join('\n').replaceAll('sphere(', 'ball(')}`; }
}

// ---------------------------------------------------------------- общие узлы подвижного состава
export const COL = {
  bogie: '#22252C', wheel: '#3A3D44', frame: '#1A1C22', roof: '#5B6270', roofD: '#3E434E', glass: '#16203A', glassCab: '#24365E',
  lamp: '#FFF2C8', red: '#FF3B2F', win: '#FFC77A', winCool: '#CFE6FF', coupler: '#4A4E58', insul: '#E8E2D0', panto: '#2B2F36', yellow: '#FFC93C',
};

/** Тележка: рама + колёса по осям. */
export function bogie(m, x, axles = 2, base = 2.1, wr = 0.46, w = 2.36) {
  const L = base * (axles - 1) + 1.3;
  m.part(box(L, w - 0.3, 0.42, x, 0, 0.5), paint(COL.bogie, 0.8));
  for (let i = 0; i < axles; i++) {
    const ax = x - base * (axles - 1) / 2 + i * base;
    for (const s of [-1, 1]) m.part(cylY(wr, 0.16, ax, s * 0.76, wr, 14), paint(COL.wheel, 0.5));
    m.part(box(0.5, 0.2, 0.24, ax, 0, 0.32), paint(COL.frame, 0.8)); // букса
  }
  for (const s of [-1, 1]) m.part(box(L - 0.4, 0.12, 0.2, x, s * (w / 2 - 0.12), 0.62), paint(COL.frame, 0.8)); // боковины
}

/** Автосцепка СА-3 у торца (dir = +1 перед, −1 зад). */
export function coupler(m, x, dir, z = 1.02) {
  // в составе торцы стоят с зазором 0,55 (consists.js GAP): сцепка выступает на 0,27 — головы соседей встречаются
  m.part(box(0.6, 0.3, 0.24, x - dir * 0.15, 0, z - 0.12), paint(COL.coupler, 0.5));
  m.part(box(0.14, 0.46, 0.32, x + dir * 0.2, 0, z - 0.16), paint(COL.coupler, 0.5));
}

/** Токоприёмник (полупантограф Т-10 «ромб» упрощённо), опора на крыше z. */
export function pantograph(m, x, z, { raised = 0.95, w = 1.9 } = {}) {
  for (const s of [-1, 1]) m.part(cylZ(0.09, 0.24, x - 0.5, s * 0.55, z, 6), paint(COL.insul, 0.4));
  m.part(box(1.6, 1.3, 0.08, x - 0.4, 0, z + 0.22), paint(COL.panto, 0.5));
  const top = z + 0.3 + raised;
  for (const s of [-1, 1]) {
    m.part(tube([[x - 1.0, s * 0.5, z + 0.3], [x - 0.1, s * 0.45, z + 0.3 + raised * 0.55], [x + 0.25, s * 0.4, top]], 0.035), paint(COL.panto, 0.5));
    m.part(tube([[x + 0.25, s * 0.4, top], [x - 0.35, s * 0.45, z + 0.3 + raised * 0.55]], 0.03), paint(COL.panto, 0.5));
  }
  m.part(box(0.12, w, 0.06, x + 0.25, 0, top), paint('#9AA2AE', 0.3)); // полоз
}

/** Ряд окон-«свечений» на обоих бортах. */
export function windows(m, xs, z0, z1, ww, w, color = COL.win, depth = 0.06) {
  for (const x of xs) for (const s of [-1, 1]) m.part(box(ww, depth, z1 - z0, x, s * (w / 2), z0), glow(color));
}
export const spread = (x0, x1, count) => Array.from({ length: count }, (_, i) => x0 + (x1 - x0) * (count === 1 ? 0.5 : i / (count - 1)));

/** Фары/буферные огни на лбу: пара белых + пара красных. */
export function headlights(m, x, ys, z, r = 0.13, red = true) {
  for (const y of ys) m.part(cylX(r, 0.08, x, y, z, 10), glow(COL.lamp));
  if (red) for (const y of ys) m.part(cylX(r * 0.6, 0.08, x - 0.01, y * 1.25, z - 0.32, 8), glow(COL.red));
}
