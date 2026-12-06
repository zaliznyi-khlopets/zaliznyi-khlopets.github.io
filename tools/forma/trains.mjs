// Парк поездов «Залізний хлопець»: украинские серии в мультяшном low-poly. Форма и окраска — по фото серий
// (Википедия/Commons: ЧС2, ЧС4, ЧС8, ВЛ80, 2ТЕ116, ЧМЕ3, ЕР9, ЕКр1, HRCS2, EJ 675), без логотипов и бортовых надписей.
// Масштаб игры: длина ≈ 0,65 реальной, крыша вагона 3,57 м (см. docs/TRAINS.md).
// Оси Forma: X — вперёд, Y — влево, Z — вверх. build.mjs поворачивает в оси игры (перед в +Z).
import {
  Model, paint, glow, rrect, alongX, sideY, planZ, vbox, slab, box, cylY, cylX, cylZ, tube,
  COL, bogie, coupler, pantograph, spread,
} from './lib.mjs';

const W = 2.9;          // ширина кузова
const ZB = 1.05;        // низ кузова (над рамой)
const ROOF = 3.57;      // крыша вагонов/электричек — по ней бегают
const SIDE = W / 2;

// ---------------------------------------------------------------- формы
/** План головы с сужающимся носом (для «Тарпана», HRCS2). */
function taperPlan(h, rearX, noseLen, k = 0.32, seg = 7) {
  const pts = [[rearX, -SIDE]];
  for (let i = 0; i <= seg; i++) { const t = i / seg; pts.push([h - noseLen + noseLen * t, -SIDE * (k + (1 - k) * Math.sqrt(1 - t * t))]); }
  for (let i = seg; i >= 0; i--) { const t = i / seg; pts.push([h - noseLen + noseLen * t, SIDE * (k + (1 - k) * Math.sqrt(1 - t * t))]); }
  pts.push([rearX, SIDE]);
  return pts;
}

/** Кузов: пересечение бокового профиля, плана и сечения. prof — профиль лба [расстояние от торца внутрь, z].
 *  both — кабины с двух сторон; иначе зад — плоский торец (вагон состава). */
function shell(L, prof, { planR = 1.0, plan = null, shoulder = 0.42, zr = 3.45, both = true, zb = ZB } = {}) {
  const h = L / 2;
  const front = prof.map(([x, z]) => [h - x, z]);
  const rear = both ? [...front].reverse().map(([x, z]) => [-x, z]) : [[-h, zr], [-h, zb]];
  const side = [[front[0][0], zb], ...front, ...rear];
  if (both) side.push([rear.at(-1)[0], zb]);
  const pl = plan || rrect(-h, -SIDE, h, SIDE, both ? planR : [planR, planR, 0, 0], 4);
  const sec = rrect(-SIDE, zb, SIDE, zr + 0.01, [0, shoulder, shoulder, 0], 3);
  return `${sideY(side, W + 0.2)} | intersect(${planZ(pl, zb - 0.1, zr + 0.5)}) | intersect(${alongX(sec, -h - 1, h + 1)})`;
}
/** Прямой кузов вагона. */
const carShell = (L, zr = ROOF, shoulder = 0.5, zb = ZB) => alongX(rrect(-SIDE, zb, SIDE, zr, [0, shoulder, shoulder, 0], 3), -L / 2, L / 2);

/** x поверхности лба на поперечной координате y (для фар на скруглённом плане). */
const faceX = (h, y, r) => { const c = SIDE - r, a = Math.abs(y); return a <= c ? h : h - r + Math.sqrt(Math.max(0, r * r - (a - c) ** 2)); };

// ---------------------------------------------------------------- окраска
const P = (hex, r = 0.55) => paint(hex, r);
const G = (hex) => glow(hex);
/** Объёмы окон на обоих бортах. */
const sideWins = (xs, ww, z0, z1, mat, inner = 0.3, side = SIDE) => xs.flatMap((x) => [1, -1].map((s) => [vbox(x - ww / 2, x + ww / 2, s > 0 ? side - inner : -side - 1, s > 0 ? side + 1 : -side + inner, z0, z1), mat]));
/** Лобовые стёкла: пара окон со стойкой. */
const windshield = (x0, x1, z0, z1, half = 1.22, post = 0.06, mat = G(COL.glassCab)) => [[vbox(x0, x1, -half, -post, z0, z1), mat], [vbox(x0, x1, post, half, z0, z1), mat]];
const oneShield = (x0, x1, z0, z1, half = 1.25, mat = G(COL.glassCab)) => [[vbox(x0, x1, -half, half, z0, z1), mat]];

// ---------------------------------------------------------------- узлы
function underframe(m, L, { axles = 3, base = 1.5, bogieX = 4.2, plow = [1, -1], frame = COL.frame } = {}) {
  m.part(box(L - 0.4, W - 0.2, ZB - 0.72, 0, 0, 0.72), P(frame, 0.8));
  bogie(m, bogieX, axles, base); bogie(m, -bogieX, axles, base);
  coupler(m, L / 2, 1); coupler(m, -L / 2, -1);
  for (const d of plow) m.part(box(0.25, W - 0.5, 0.42, d * (L / 2 - 0.2), 0, 0.42), P('#2A2D33', 0.7));
}
/** Фары: верхний прожектор + пара буферных белых и красных. */
function lamps(m, h, r, dirs, { top = 3.3, topX = null, low = 1.72, ly = 0.85, red = true } = {}) {
  for (const d of dirs) {
    if (top) m.part(cylX(0.17, 0.2, d * (topX ?? h - 0.95), 0, top, 12), G(COL.lamp));
    for (const s of [-1, 1]) {
      m.part(cylX(0.12, 0.12, d * (faceX(h, ly, r) - 0.02), s * ly, low, 10), G(COL.lamp));
      if (red) m.part(cylX(0.08, 0.12, d * (faceX(h, ly + 0.25, r) - 0.02), s * (ly + 0.25), low - 0.24, 8), G(COL.red));
    }
  }
}
/** Перехідна «гармошка» на плоском торці. */
const gangway = (m, x, dir, zr = 3.3) => m.part(box(0.3, 1.5, zr - 1.2, x + dir * 0.1, 0, 1.2), P('#2A2D33', 0.8));
/** Вентиляційні грибки на даху вагона. */
const vents = (m, xs, z) => xs.forEach((x) => m.part(cylZ(0.24, 0.16, x, 0, z - 0.04, 8), P(COL.roofD, 0.6)));

// ================================================================ ЛОКОМОТИВИ
// ЧС4 — пасажирський електровоз змінного струму: синій, червоно-жовта смуга, округлий лоб, два струмоприймачі
function chs4() {
  const m = new Model('chs4'); const L = 14, h = L / 2, R = 1.15;
  const body = shell(L, [[0, ZB], [0, 1.95], [0.1, 2.4], [0.62, 3.1], [0.85, 3.3], [1.15, 3.42], [1.5, 3.45]], { planR: R });
  m.paintBy(body, [
    ...windshield(h - 0.9, h + 0.2, 2.42, 3.08), ...windshield(-h - 0.2, -h + 0.9, 2.42, 3.08),
    ...sideWins([h - 1.85, -h + 1.85], 0.76, 2.42, 2.98, G(COL.glassCab)),
    ...sideWins(spread(-3.9, 3.9, 9), 0.62, 2.62, 3.02, P('#1F3466', 0.7)),
    [slab(3.3, 9), P('#7C8494', 0.6)],
    [slab(1.62, 1.86), P('#E8402F')], [slab(1.86, 1.95), P('#FFC93C')], [slab(1.36, 1.44), P('#FFC93C')], [slab(0, 1.36), P('#26457F', 0.6)],
  ], P('#2D5FB8', 0.5));
  underframe(m, L);
  pantograph(m, 3.7, 3.45); pantograph(m, -3.7, 3.45);
  m.part(box(3.2, 1.5, 0.28, 0, 0, 3.4), P(COL.roofD, 0.6));
  for (const x of [-1.2, 0, 1.2]) m.part(cylZ(0.09, 0.32, x, 0.5, 3.66, 8), P(COL.insul, 0.4));
  lamps(m, h, R, [1, -1], { top: 3.3, topX: h - 1.08 });
  return m;
}

// ЧС2 — «Чебурашка»: зелений, червона смуга, дуже округлий ніс, бічні віконця
function chs2() {
  const m = new Model('chs2'); const L = 13.8, h = L / 2, R = 1.4;
  const body = shell(L, [[0, ZB], [0, 1.75], [0.18, 2.3], [0.75, 3.02], [1.15, 3.3], [1.7, 3.45]], { planR: R, shoulder: 0.55 });
  m.paintBy(body, [
    ...windshield(h - 1.0, h + 0.2, 2.35, 2.98, 1.15), ...windshield(-h - 0.2, -h + 1.0, 2.35, 2.98, 1.15),
    ...sideWins([h - 1.95, -h + 1.95], 0.7, 2.38, 2.92, G(COL.glassCab)),
    ...sideWins(spread(-4.2, 4.2, 11), 0.42, 2.55, 2.95, G('#3A4A3E')),
    [slab(3.32, 9), P('#6F7884', 0.6)],
    [slab(1.58, 1.82), P('#D93A2B')], [slab(1.82, 1.88), P('#EDE3C8')], [slab(1.52, 1.58), P('#EDE3C8')], [slab(0, 1.4), P('#245A3E', 0.6)],
  ], P('#2F7D55', 0.5));
  underframe(m, L);
  pantograph(m, 3.6, 3.45); pantograph(m, -3.6, 3.45);
  m.part(box(4.2, 1.4, 0.24, 0, 0, 3.42), P(COL.roofD, 0.6));
  lamps(m, h, R, [1, -1], { top: 3.22, topX: h - 1.12, low: 1.7, ly: 0.7 });
  return m;
}

// ЧС8 — дві секції, кутастий лоб, синій із жовтою смугою (одна секція; склад = секція + розвернута секція)
function chs8() {
  const m = new Model('chs8'); const L = 12.5, h = L / 2, R = 0.3;
  const body = shell(L, [[0, ZB], [0, 2.25], [0.55, 3.22], [0.72, 3.45]], { planR: R, both: false, shoulder: 0.35 });
  m.paintBy(body, [
    ...windshield(h - 0.75, h + 0.2, 2.4, 3.16, 1.25),
    ...sideWins([h - 1.5], 0.7, 2.4, 2.98, G(COL.glassCab)),
    ...sideWins(spread(-5.0, 3.2, 7), 0.8, 2.6, 3.0, P('#1C2E5E', 0.7)),
    [vbox(h - 0.5, h + 1, -2, 2, ZB, 2.2), P('#F2C21B')], // жовтий «фартух» лоба
    [slab(3.3, 9), P('#7C8494', 0.6)],
    [slab(1.75, 1.95), P('#FFC93C')], [slab(1.95, 2.02), P('#EEF1FA')], [slab(0, 1.4), P('#1E3F80', 0.6)],
  ], P('#2453A6', 0.5));
  underframe(m, L, { axles: 2, base: 2.0, bogieX: 3.8, plow: [1] });
  gangway(m, -h, -1, 3.3);
  pantograph(m, -2.6, 3.45);
  m.part(box(2.6, 1.4, 0.26, 1.0, 0, 3.4), P(COL.roofD, 0.6));
  lamps(m, h, R, [1], { top: 3.32, topX: h - 0.62, low: 1.62, ly: 0.9 });
  return m;
}

// ВЛ80 — дві секції, плаский лоб, зелений, червоно-жовті «вуса» на лобі, прожектор-«банка» на даху
function vl80() {
  const m = new Model('vl80'); const L = 12, h = L / 2, R = 0.22;
  const body = shell(L, [[0, ZB], [0, 2.32], [0.28, 3.3], [0.45, 3.45]], { planR: R, both: false, shoulder: 0.3 });
  m.paintBy(body, [
    ...windshield(h - 0.55, h + 0.2, 2.42, 3.12, 1.2, 0.09),
    ...sideWins([h - 1.35], 0.66, 2.42, 2.96, G(COL.glassCab)),
    ...sideWins(spread(-4.8, 3.0, 8), 0.55, 2.56, 2.98, G('#2F4A44')),
    [slab(3.3, 9), P('#6C7480', 0.6)],
    [slab(1.95, 2.18), P('#D93A2B')], [slab(1.86, 1.95), P('#FFC93C')], [slab(2.18, 2.25), P('#FFC93C')], [slab(0, 1.42), P('#2A6E55', 0.6)],
  ], P('#3A9A76', 0.5));
  underframe(m, L, { axles: 2, base: 2.0, bogieX: 3.6, plow: [1] });
  gangway(m, -h, -1, 3.3);
  pantograph(m, -2.4, 3.45);
  m.part(box(3.4, 1.6, 0.22, 0.8, 0, 3.42), P(COL.roofD, 0.6));
  m.part(cylX(0.26, 0.5, h - 0.45, 0, 3.62, 12), P('#3A9A76')); m.part(cylX(0.2, 0.06, h - 0.18, 0, 3.62, 12), G(COL.lamp)); // «банка»
  lamps(m, h, R, [1], { top: 0, low: 1.68, ly: 0.95 });
  return m;
}

// 2ТЕ116 — тепловоз, дві секції: лоб із «носом»-капотом, синій із жовтими смугами, червоний буфер, вентилятори на даху
function te116() {
  const m = new Model('te116'); const L = 12.5, h = L / 2, R = 0.35;
  const body = shell(L, [[0, ZB], [0, 2.02], [0.55, 2.16], [0.72, 3.18], [0.98, 3.45]], { planR: R, both: false, shoulder: 0.35 });
  m.paintBy(body, [
    ...windshield(h - 0.95, h - 0.45, 2.3, 3.12, 1.2, 0.08),
    ...sideWins([h - 1.7], 0.6, 2.36, 2.95, G(COL.glassCab)),
    ...sideWins(spread(-4.9, 2.6, 6), 1.0, 2.25, 2.95, P('#1F3F7E', 0.8)), // жалюзі
    [vbox(h - 0.58, h + 1, -2, 2, 1.2, 2.2), P('#F2C21B')],
    [slab(3.3, 9), P('#5B6270', 0.6)],
    [slab(1.48, 1.62), P('#FFC93C')], [slab(2.06, 2.16), P('#FFC93C')], [slab(0, 1.2), P('#C8352A', 0.6)],
  ], P('#2C62C0', 0.5));
  underframe(m, L, { axles: 3, base: 1.45, bogieX: 3.9, plow: [1] });
  gangway(m, -h, -1, 3.3);
  for (const x of [-4.2, -2.9, -1.6]) { m.part(cylZ(0.5, 0.12, x, 0, 3.4, 16), P('#2A2D33', 0.7)); m.part(cylZ(0.12, 0.14, x, 0, 3.44, 8), P('#8A909A', 0.5)); }
  m.part(cylZ(0.17, 0.4, 0.6, 0, 3.4, 10), P('#2A2D33', 0.6)); // вихлоп
  lamps(m, h, R, [1], { top: 3.26, topX: h - 0.9, low: 1.82, ly: 0.9 });
  return m;
}

// ЧМЕ3 — маневровий: довгий капот, кабіна ближче до краю, зелено-кремовий з червоною смугою, жовті поручні
function chme3() {
  const m = new Model('chme3'); const L = 11.5, h = L / 2;
  const hoodSec = rrect(-1.1, ZB, 1.1, 2.95, [0, 0.35, 0.35, 0], 3);
  const shortSec = rrect(-1.0, ZB, 1.0, 2.55, [0, 0.3, 0.3, 0], 3);
  const cabSec = rrect(-SIDE, ZB, SIDE, 3.95, [0, 0.3, 0.3, 0], 3);
  const bands = [[slab(1.62, 1.8), P('#EDE3C8')], [slab(1.05, 1.32), P('#C8352A')]];
  m.paintBy(alongX(hoodSec, -h + 0.3, 1.9), [...sideWins(spread(-4.6, 0.8, 5), 0.7, 2.0, 2.7, P('#2A4A36', 0.8), 0.2, 1.1), ...bands], P('#3E8F5A'));
  m.paintBy(alongX(cabSec, 1.9, 4.2), [...sideWins([3.05], 1.2, 2.55, 3.35, G(COL.glassCab)), [vbox(4.0, 5, -1.2, 1.2, 2.6, 3.4), G(COL.glassCab)], [vbox(1.0, 2.1, -1.2, 1.2, 2.6, 3.4), G(COL.glassCab)], [slab(3.7, 9), P('#6C7480', 0.6)], ...bands], P('#3E8F5A'));
  m.paintBy(alongX(shortSec, 4.2, h - 0.25), [...bands], P('#3E8F5A'));
  m.part(box(L - 0.2, W, 0.18, 0, 0, ZB - 0.05), P('#2A2D33', 0.7)); // настил
  for (const s of [-1, 1]) m.part(tube([[-h + 0.4, s * 1.38, ZB + 0.95], [1.8, s * 1.38, ZB + 0.95]], 0.035), P('#FFC93C', 0.4));
  for (const d of [1, -1]) for (let i = 0; i < 6; i++) m.part(box(0.06, 0.32, 0.36, d * (h - 0.05), -1.25 + i * 0.5, 0.75), P(i % 2 ? '#1A1C22' : '#FFC93C', 0.6)); // «зебра»
  underframe(m, L, { axles: 3, base: 1.3, bogieX: 3.3 });
  m.part(cylZ(0.13, 0.5, -1.0, 0, 2.9, 8), P('#2A2D33', 0.6));
  for (const d of [1, -1]) { const x = d > 0 ? h - 0.24 : -h + 0.3, top = d > 0 ? 2.3 : 2.7; m.part(cylX(0.13, 0.1, x, 0, top, 10), G(COL.lamp)); for (const s of [-1, 1]) m.part(cylX(0.08, 0.1, d * (h - 0.02), s * 1.1, 1.5, 8), G(COL.red)); }
  return m;
}

// ================================================================ ЕЛЕКТРОПОЇЗДИ
// ЕР9 — типова «електричка»: зелена, червоно-жовті «вуса» на лобі, дві шибки, прожектор-брова над ними
function er9Head() {
  const m = new Model('er9_head'); const L = 14.5, h = L / 2, R = 0.38;
  const body = shell(L, [[0, ZB], [0, 2.3], [0.2, 3.15], [0.42, 3.45], [0.7, ROOF]], { planR: R, both: false, shoulder: 0.45, zr: ROOF });
  m.paintBy(body, [
    ...windshield(h - 0.5, h + 0.2, 2.38, 3.1, 1.18, 0.1),
    ...sideWins([h - 1.25], 0.6, 2.38, 3.0, G(COL.glassCab)),
    ...sideWins(spread(-5.6, 3.0, 7), 0.95, 2.28, 2.98, G(COL.win)),
    ...sideWins([-h + 0.9, h - 2.55], 0.9, 1.3, 3.05, P('#244F33', 0.6)), // двері
    [vbox(h - 0.42, h + 1, -2, 2, 1.25, 1.62), P('#D93A2B')], [vbox(h - 0.42, h + 1, -2, 2, 1.62, 2.22), P('#F2C230')],
    [slab(3.3, 9), P('#6F7884', 0.6)],
    [slab(1.62, 1.72), P('#D93A2B')], [slab(1.72, 1.8), P('#F2C230')], [slab(0, 1.3), P('#22502F', 0.6)],
  ], P('#2F7A4A', 0.5));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.5, plow: [1] });
  gangway(m, -h, -1, 3.3);
  m.part(box(0.4, 1.0, 0.28, h - 0.42, 0, 3.32), P('#2F7A4A')); m.part(cylX(0.13, 0.06, h - 0.2, 0, 3.46, 10), G(COL.lamp)); // брова з прожектором
  lamps(m, h, R, [1], { top: 0, low: 1.95, ly: 0.95 });
  vents(m, spread(-5.5, 3.5, 5), ROOF);
  return m;
}
function er9Car() {
  const m = new Model('er9_car'); const L = 14, h = L / 2;
  m.paintBy(carShell(L, ROOF, 0.45), [
    ...sideWins(spread(-4.3, 4.3, 8), 0.9, 2.28, 2.98, G(COL.win)),
    ...sideWins([-h + 0.9, h - 0.9], 0.9, 1.3, 3.05, P('#244F33', 0.6)),
    [slab(3.3, 9), P('#6F7884', 0.6)], [slab(1.62, 1.72), P('#D93A2B')], [slab(1.72, 1.8), P('#F2C230')], [slab(0, 1.3), P('#22502F', 0.6)],
  ], P('#2F7A4A', 0.5));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.4, plow: [] });
  gangway(m, h, 1); gangway(m, -h, -1);
  pantograph(m, 2.2, ROOF - 0.02);
  m.part(box(2.6, 1.3, 0.22, -2.5, 0, ROOF - 0.06), P(COL.roofD, 0.6));
  return m;
}

// ЕКр1 «Тарпан» — довгий заокруглений ніс, срібло, помаранчево-червоне «підборіддя» і смуга, чорна стрічка вікон
function tarpanHead() {
  const m = new Model('tarpan_head'); const L = 16, h = L / 2, NOSE = 4.6;
  const body = shell(L, [[0, ZB], [0, 1.25], [0.35, 1.68], [1.3, 2.28], [2.5, 2.98], [3.5, 3.38], [4.5, ROOF]], { plan: taperPlan(h, -h, NOSE, 0.34), both: false, zr: ROOF, shoulder: 0.55 });
  const RED = P('#E8501F', 0.45);
  m.paintBy(body, [
    [`${vbox(h - 3.55, h - 0.9, -1.25, 1.25, 2.05, 3.4)} | intersect(${slab(0, 3.4)})`, G('#1B2436')], // велике лобове скло
    ...sideWins(spread(-6.4, 2.0, 7), 1.05, 2.05, 2.72, G(COL.win)),
    [vbox(h - 2.9, h + 1, -2, 2, ZB - 0.2, 1.72), RED], // підборіддя
    [vbox(h - 1.15, h + 1, -2, 2, 1.72, 2.05), P('#1A1C22', 0.5)],
    [slab(3.42, 9), P('#9AA2AE', 0.5)],
    [slab(1.95, 2.78), G('#16203A')], [slab(2.78, 2.92), RED], [slab(1.55, 1.72), RED], [slab(0, 1.55), P('#9FA6B0', 0.5)],
  ], P('#D7DBE0', 0.4));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.8, plow: [] });
  gangway(m, -h, -1);
  for (const s of [-1, 1]) { m.part(cylX(0.12, 0.2, h - 0.62, s * 0.62, 1.86, 10), G(COL.lamp)); m.part(cylX(0.07, 0.2, h - 0.95, s * 0.86, 1.86, 8), G(COL.red)); }
  vents(m, spread(-6, 1.5, 4), ROOF);
  return m;
}
function tarpanCar() {
  const m = new Model('tarpan_car'); const L = 15, h = L / 2, RED = P('#E8501F', 0.45);
  m.paintBy(carShell(L, ROOF, 0.55), [
    ...sideWins(spread(-5.2, 5.2, 8), 1.05, 2.05, 2.72, G(COL.win)),
    ...sideWins([-h + 0.8, h - 0.8], 0.8, 1.2, 2.95, P('#B8BEC6', 0.5)),
    [slab(3.42, 9), P('#9AA2AE', 0.5)], [slab(1.95, 2.78), G('#16203A')], [slab(2.78, 2.92), RED], [slab(1.55, 1.72), RED], [slab(0, 1.55), P('#9FA6B0', 0.5)],
  ], P('#D7DBE0', 0.4));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.6, plow: [] });
  gangway(m, h, 1); gangway(m, -h, -1);
  pantograph(m, 2.0, ROOF - 0.02);
  return m;
}

// HRCS2 «Інтерсіті+» (Hyundai) — гострий клин, білий, жовтий ніс із чорним склом, темна стрічка вікон, синя лінія
function hrcs2Head() {
  const m = new Model('hrcs2_head'); const L = 16, h = L / 2, NOSE = 5.0;
  const body = shell(L, [[0, ZB], [0, 1.35], [0.7, 1.75], [2.2, 2.55], [3.7, 3.22], [5.0, ROOF]], { plan: taperPlan(h, -h, NOSE, 0.22), both: false, zr: ROOF, shoulder: 0.55 });
  m.paintBy(body, [
    [`${vbox(h - 4.0, h - 1.4, -1.3, 1.3, 2.18, 3.5)}`, G('#141A28')],
    ...sideWins(spread(-6.4, 1.8, 7), 1.0, 2.12, 2.82, G(COL.win)),
    [vbox(h - 3.0, h + 1, -2, 2, ZB - 0.2, 2.18), P('#F2C21B', 0.45)],
    [slab(3.45, 9), P('#B8BEC6', 0.5)],
    [slab(2.05, 2.9), G('#1A2030')], [slab(1.55, 1.72), P('#1E4FA0')], [slab(0, 1.3), P('#8A929C', 0.5)],
  ], P('#ECEFF2', 0.4));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.8, plow: [] });
  gangway(m, -h, -1);
  for (const s of [-1, 1]) m.part(cylX(0.11, 0.24, h - 1.0, s * 0.55, 1.62, 10), G(COL.lamp));
  vents(m, spread(-6, 1, 4), ROOF);
  return m;
}
function hrcs2Car() {
  const m = new Model('hrcs2_car'); const L = 15, h = L / 2;
  m.paintBy(carShell(L, ROOF, 0.55), [
    ...sideWins(spread(-5.2, 5.2, 8), 1.0, 2.12, 2.82, G(COL.win)),
    [slab(3.45, 9), P('#B8BEC6', 0.5)], [slab(2.05, 2.9), G('#1A2030')], [slab(1.55, 1.72), P('#1E4FA0')], [slab(0, 1.3), P('#8A929C', 0.5)],
  ], P('#ECEFF2', 0.4));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.6, plow: [] });
  gangway(m, h, 1); gangway(m, -h, -1);
  pantograph(m, -2.0, ROOF - 0.02);
  return m;
}

// Škoda EJ 675 — двоповерховий: високий, біло-синій з червоною лінією, велике лобове скло
const EJ_TOP = 4.25;
function ej675Head() {
  const m = new Model('ej675_head'); const L = 16, h = L / 2, R = 0.7;
  const body = shell(L, [[0, ZB - 0.1], [0, 2.05], [0.35, 2.45], [0.8, 3.75], [1.05, 4.12], [1.35, EJ_TOP]], { planR: R, both: false, zr: EJ_TOP, shoulder: 0.6, zb: ZB - 0.1 });
  m.paintBy(body, [
    ...oneShield(h - 1.0, h + 0.3, 2.55, 3.8, 1.25, G('#141A28')),
    ...sideWins(spread(-6.3, 3.6, 7), 1.0, 1.3, 1.92, G(COL.win)),
    ...sideWins(spread(-6.3, 3.6, 7), 1.0, 2.75, 3.4, G(COL.win)),
    ...sideWins([h - 1.6], 0.5, 2.6, 3.4, G(COL.glassCab)),
    [vbox(h - 0.5, h + 1, -2, 2, 0, 1.55), P('#D93A2B')],
    [slab(4.0, 9), P('#B8BEC6', 0.5)],
    [slab(2.18, 2.3), P('#D93A2B')], [slab(0, 2.18), P('#2565C8')],
  ], P('#EEF1F5', 0.4));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.9, plow: [] });
  gangway(m, -h, -1, 4.0);
  for (const s of [-1, 1]) { m.part(cylX(0.12, 0.1, faceX(h, 0.85, R), s * 0.85, 2.3, 10), G(COL.lamp)); m.part(cylX(0.08, 0.1, faceX(h, 1.1, R), s * 1.1, 2.05, 8), G(COL.red)); }
  return m;
}
function ej675Car() {
  const m = new Model('ej675_car'); const L = 16, h = L / 2;
  m.paintBy(carShell(L, EJ_TOP, 0.6, ZB - 0.1), [
    ...sideWins(spread(-5.6, 5.6, 8), 1.0, 1.3, 1.92, G(COL.win)),
    ...sideWins(spread(-5.6, 5.6, 8), 1.0, 2.75, 3.4, G(COL.win)),
    [slab(4.0, 9), P('#B8BEC6', 0.5)], [slab(2.18, 2.3), P('#D93A2B')], [slab(0, 2.18), P('#2565C8')],
  ], P('#EEF1F5', 0.4));
  underframe(m, L, { axles: 2, base: 2.2, bogieX: 4.9, plow: [] });
  gangway(m, h, 1, 4.0); gangway(m, -h, -1, 4.0);
  pantograph(m, 2.5, EJ_TOP - 0.02);
  return m;
}

// ================================================================ ВАГОНИ
// Купе — синій із жовтою смугою, рівний ряд вікон, частина темна (сплять)
function passengerCar(name, { body, stripe, stripe2, under, xs, ww, dark = [] }) {
  const m = new Model(name); const L = 16, h = L / 2;
  m.paintBy(carShell(L, ROOF, 0.5), [
    ...xs.flatMap((x, i) => sideWins([x], ww, 2.12, 2.85, G(dark.includes(i) ? '#2A3352' : COL.win))),
    ...sideWins([-h + 0.75, h - 0.75], 0.5, 2.3, 2.8, G(COL.glassCab)),
    ...sideWins([-h + 0.75, h - 0.75], 0.8, 1.35, 3.0, P(under, 0.6)),
    [slab(3.3, 9), P('#5B6270', 0.6)], [slab(1.62, 1.8), P(stripe)], ...(stripe2 ? [[slab(2.92, 3.0), P(stripe2)]] : []), [slab(0, 1.35), P(under, 0.6)],
  ], P(body, 0.5));
  underframe(m, L, { axles: 2, base: 2.0, bogieX: 5.4, plow: [] });
  gangway(m, h, 1); gangway(m, -h, -1);
  vents(m, spread(-6, 6, 6), ROOF);
  m.part(box(0.9, 1.1, 0.5, -2, 0, 0.55), P('#2A2D33', 0.7)); // ящик під вагоном
  return m;
}
const kupe = () => passengerCar('kupe', { body: '#1F4FA3', stripe: '#F5C518', under: '#17397A', xs: spread(-5.6, 5.6, 9), ww: 0.95, dark: [1, 4, 6] });
const plats = () => passengerCar('plats', { body: '#2C5E43', stripe: '#E9DFC2', stripe2: '#E9DFC2', under: '#21472F', xs: spread(-5.8, 5.8, 12), ww: 0.7, dark: [2, 3, 9] });

// Критий вантажний: червоно-брунатний, ребра, розсувні двері, заокруглений дах (по ньому бігають)
function boxcar() {
  const m = new Model('boxcar'); const L = 12, h = L / 2;
  m.paintBy(carShell(L, ROOF, 0.35), [
    ...sideWins([0], 2.0, 1.15, 3.1, P('#6E2A1E', 0.7)),
    [slab(3.32, 9), P('#5E2A20', 0.7)],
  ], P('#8A3324', 0.7));
  for (const x of spread(-h + 0.3, h - 0.3, 9)) if (Math.abs(x) > 1.2) for (const s of [-1, 1]) m.part(box(0.12, 0.08, 2.2, x, s * (SIDE + 0.02), 1.1), P('#6E2A1E', 0.7));
  for (const s of [-1, 1]) m.part(box(2.4, 0.06, 0.1, 0, s * (SIDE + 0.05), 3.1), P('#3A3D44', 0.6)); // напрямна дверей
  underframe(m, L, { axles: 2, base: 1.85, bogieX: 4.0, plow: [] });
  return m;
}

// Цистерна: чорна бочка з кремовим бандажем, горловина, драбини (кругла — не бігати)
function tank() {
  const m = new Model('tank'); const L = 11, R = 1.32, ZC = 2.4;
  m.part(`${cylX(R, L - 0.6, 0, 0, ZC, 20)}`, P('#1E2026', 0.45));
  for (const d of [1, -1]) m.part(`sphere(${R}) | scale(0.28,1,1) | move(${d * (L / 2 - 0.3)},0,${ZC})`, P('#1E2026', 0.45));
  m.part(cylX(R + 0.02, 0.35, 0, 0, ZC, 20), P('#E9DFC2', 0.6));
  m.part(cylZ(0.42, 0.55, 0, 0, ZC + R - 0.15, 12), P('#2A2D33', 0.5));
  m.part(box(1.6, 1.6, 0.06, 0, 0, ZC + R + 0.3), P('#3A3D44', 0.6)); // помост
  for (const s of [-1, 1]) m.part(tube([[0.6, s * 0.8, ZC + R + 0.3], [0.6, s * 0.8, ZC + R + 0.75], [-0.6, s * 0.8, ZC + R + 0.75], [-0.6, s * 0.8, ZC + R + 0.3]], 0.03), P('#FFC93C', 0.4));
  m.part(box(L - 0.6, 1.2, 0.3, 0, 0, 1.0), P(COL.frame, 0.8));
  underframe(m, L, { axles: 2, base: 1.85, bogieX: 3.6, plow: [] });
  return m;
}

// Хопер-зерновоз: сірий, скошені торці, ребра, бункери знизу; дах рівний (бігати можна)
function hopper() {
  const m = new Model('hopper'); const L = 11, h = L / 2;
  const prof = [[-h, 1.55], [-h + 0.9, 1.0], [h - 0.9, 1.0], [h, 1.55], [h, ROOF - 0.1], [h - 0.15, ROOF], [-h + 0.15, ROOF], [-h, ROOF - 0.1]];
  m.paintBy(sideY(prof, W), [[slab(ROOF - 0.12, 9), P('#7E858E', 0.6)], [slab(0, 1.25), P('#6E757E', 0.6)]], P('#A3AAB2', 0.6));
  for (const x of spread(-h + 0.6, h - 0.6, 8)) for (const s of [-1, 1]) m.part(box(0.12, 0.08, ROOF - 1.6, x, s * (SIDE + 0.02), 1.45), P('#8A929C', 0.6));
  for (const x of [-2.6, 0, 2.6]) m.part(`cone(0.75, 0.25, 0.65) | rot(180,0,0) | move(${x},0,1.05)`, P('#7E858E', 0.6));
  for (const x of [-2.5, 0, 2.5]) m.part(box(0.5, 1.6, 0.08, x, 0, ROOF), P('#5B6270', 0.6)); // люки
  bogie(m, 3.7, 2, 1.85); bogie(m, -3.7, 2, 1.85); coupler(m, h, 1); coupler(m, -h, -1);
  m.part(box(L - 0.2, 0.4, 0.25, 0, 0, 0.85), P(COL.frame, 0.8));
  return m;
}

// Піввагон: відкритий, брунатний зі стійками, вугілля шапкою (вище стрибка — це перешкода)
function gondola() {
  const m = new Model('gondola'); const L = 11, h = L / 2, TOP = 2.95;
  m.part(`${box(L, W, TOP - ZB, 0, 0, ZB)} | cut(${box(L - 0.25, W - 0.25, 3, 0, 0, ZB + 0.25)})`, P('#6E3426', 0.75));
  for (const x of spread(-h + 0.2, h - 0.2, 11)) for (const s of [-1, 1]) m.part(box(0.14, 0.1, TOP - ZB, x, s * (SIDE + 0.03), ZB), P('#58291E', 0.75));
  m.part(`${sideY([[-h + 0.2, ZB + 0.2], [h - 0.2, ZB + 0.2], [h - 0.2, TOP - 0.1], [h - 1.6, TOP + 0.35], [-h + 1.6, TOP + 0.35], [-h + 0.2, TOP - 0.1]], W - 0.3)}`, P('#24242A', 0.9));
  underframe(m, L, { axles: 2, base: 1.85, bogieX: 3.7, plow: [] });
  return m;
}

// ================================================================ каталог
// aliases — старі імена вузлів (runner.js S4 шукає їх) з тією ж геометрією; extras.height — висота даху (як було)
export const MODELS = [
  { name: 'chs4', build: chs4, kind: 'loco', extras: { series: 'ЧС4', length: 14, height: 3.57, runnable: false }, aliases: ['loco_electric'] },
  { name: 'chs2', build: chs2, kind: 'loco', extras: { series: 'ЧС2', length: 13.8, height: 3.57, runnable: false } },
  { name: 'chs8', build: chs8, kind: 'loco', extras: { series: 'ЧС8', length: 12.5, height: 3.57, runnable: false, section: true } },
  { name: 'vl80', build: vl80, kind: 'loco', extras: { series: 'ВЛ80', length: 12, height: 3.57, runnable: false, section: true } },
  { name: 'te116', build: te116, kind: 'loco', extras: { series: '2ТЕ116', length: 12.5, height: 3.57, runnable: false, section: true } },
  { name: 'chme3', build: chme3, kind: 'loco', extras: { series: 'ЧМЕ3', length: 11.5, height: 3.95, runnable: false }, aliases: ['loco_diesel'] },
  { name: 'er9_head', build: er9Head, kind: 'emu', extras: { series: 'ЕР9', length: 14.5, height: ROOF, runnable: false }, aliases: ['elektrychka_head'] },
  { name: 'er9_car', build: er9Car, kind: 'emu', extras: { series: 'ЕР9', length: 14, height: ROOF, runnable: false }, aliases: ['elektrychka_car'] },
  { name: 'tarpan_head', build: tarpanHead, kind: 'emu', extras: { series: 'ЕКр1', length: 16, height: ROOF, runnable: true } },
  { name: 'tarpan_car', build: tarpanCar, kind: 'emu', extras: { series: 'ЕКр1', length: 15, height: ROOF, runnable: true } },
  { name: 'hrcs2_head', build: hrcs2Head, kind: 'emu', extras: { series: 'HRCS2', length: 16, height: ROOF, runnable: false } },
  { name: 'hrcs2_car', build: hrcs2Car, kind: 'emu', extras: { series: 'HRCS2', length: 15, height: ROOF, runnable: false } },
  { name: 'ej675_head', build: ej675Head, kind: 'emu', extras: { series: 'EJ 675', length: 16, height: EJ_TOP, runnable: false } },
  { name: 'ej675_car', build: ej675Car, kind: 'emu', extras: { series: 'EJ 675', length: 16, height: EJ_TOP, runnable: false } },
  { name: 'kupe', build: kupe, kind: 'coach', extras: { series: 'купе', length: 16, height: ROOF, runnable: true }, aliases: ['coach'] },
  { name: 'plats', build: plats, kind: 'coach', extras: { series: 'плацкарт', length: 16, height: ROOF, runnable: true } },
  { name: 'boxcar', build: boxcar, kind: 'freight', extras: { series: 'критий', length: 12, height: ROOF, runnable: true } },
  { name: 'tank', build: tank, kind: 'freight', extras: { series: 'цистерна', length: 11, height: 4.35, runnable: false } },
  { name: 'hopper', build: hopper, kind: 'freight', extras: { series: 'хопер', length: 11, height: ROOF, runnable: true } },
  { name: 'gondola', build: gondola, kind: 'freight', extras: { series: 'піввагон', length: 11, height: 3.3, runnable: false } },
];

// park.glb — вся гра; tarpan.glb — лише «Тарпан» для головної (кілька десятків КБ замість усього парку)
export const GROUPS = {
  'public/models/trains/park.glb': MODELS,
  'public/models/trains/tarpan.glb': MODELS.filter((m) => m.name.startsWith('tarpan_')),
};

// реквизит и платформа со шпалами — из прежнего Blender-парка (tools/blender/build_trains.py)
export const KEEP =['flatcar', 'signal_dwarf', 'signal_mast', 'catenary_mast', 'catenary_low', 'ramp', 'lamp_post'];
