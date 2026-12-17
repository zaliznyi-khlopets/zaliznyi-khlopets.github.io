// Окружение раннера и символы городов. Те же правила, что у парка: Forma, вершинные цвета, M_Paint / M_Glow.
// Соглашение: фасад смотрит в +Y Forma (в игре — в +X): слева от колеи ставим как есть, справа — с поворотом на π.
// Начало координат — у основания, по центру длины; X — вдоль колеи.
import { Model, paint, glow, rrect, alongX, sideY, planZ, vbox, slab, box, cylY, cylX, cylZ, tube, spread } from './lib.mjs';

const P = (hex, r = 0.85) => paint(hex, r);
const G = (hex) => glow(hex);
const WIN = '#FFC77A', WIN2 = '#FFE3A6', TV = '#9CC8FF', DARK = '#1E2740';
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const lit = (p = 0.4) => (rnd() < p ? G(rnd() < 0.15 ? TV : rnd() < 0.5 ? WIN : WIN2) : G(DARK));

/** Двускатная крыша вдоль X: ширина w (по Y), высота h, от z0. */
const gable = (L, w, z0, h, over = 0.3) => alongX([[-w / 2 - over, z0], [w / 2 + over, z0], [0, z0 + h]], -L / 2 - over, L / 2 + over);
/** Окна на фасаде (+Y) сеткой. */
function facade(m, xs, zs, ww, wh, y, p = 0.4, depth = 0.08) {
  for (const z of zs) for (const x of xs) m.part(box(ww, depth, wh, x, y, z), lit(p));
}

// ---------------------------------------------------------------- у колеи
// Бетонний паркан ПО-2 (дві плити по 4 м) з власними графіті: абстрактні «теги», серце, рейки-«Ж»
function fence(name, tags) {
  return () => {
    const m = new Model(name);
    m.part(box(8, 0.16, 2.3, 0, 0, 0), P('#8E8A84'));
    for (const x of [-4, 0, 4]) m.part(box(0.28, 0.3, 2.45, x, 0, 0), P('#77736D'));
    for (const x of [-2, 2]) for (const z of [0.55, 1.45]) m.part(`${box(3.2, 0.06, 0.5, x, 0.08, z)}`, P('#9C9891')); // «ромбик» рельєф
    for (const t of tags) m.part(box(t[2], 0.03, t[3], t[0], 0.11, t[1]), P(t[4], 0.6));
    return m;
  };
}
// кольори графіті — свої, яскраві на нічному світлі
const GR = { y: '#FFD23F', g: '#35E08B', r: '#FF5544', b: '#4FA3FF', p: '#E86BD8', w: '#EEF1FA', o: '#FF9F43' };
const fenceA = fence('fence_a', [[-2.6, 0.5, 1.6, 0.9, GR.b], [-2.6, 0.62, 1.2, 0.18, GR.w], [-1.2, 0.4, 0.5, 1.3, GR.y], [-0.5, 0.9, 0.9, 0.35, GR.r], [2.2, 0.6, 2.6, 0.7, GR.g], [2.2, 0.75, 2.0, 0.12, '#14301F']]);
const fenceB = fence('fence_b', [[-2.0, 0.35, 0.4, 1.5, GR.p], [-1.4, 0.35, 0.4, 1.5, GR.p], [-1.7, 1.0, 1.0, 0.3, GR.p], [1.5, 0.5, 3.0, 1.1, GR.o], [1.5, 0.7, 2.2, 0.25, GR.y], [1.5, 1.15, 1.2, 0.2, GR.r]]);
const fenceC = fence('fence_c', [[-2.4, 0.6, 0.5, 1.2, GR.y], [-1.6, 0.6, 0.5, 1.2, GR.y], [-2.0, 0.9, 1.4, 0.25, GR.y], [-2.0, 1.25, 1.4, 0.25, GR.y], [1.0, 0.45, 1.0, 1.0, GR.r], [1.8, 0.45, 1.0, 1.0, GR.r], [1.4, 0.15, 0.7, 0.8, GR.r], [3.0, 1.2, 0.6, 0.6, GR.w]]);

// Ряд гаражів: чотири металеві з різнокольоровими воротами
function garages() {
  const m = new Model('garages');
  m.part(box(14, 6, 2.6, 0, -3, 0), P('#6B6E74'));
  m.part(box(14.3, 6.4, 0.18, 0, -3, 2.6), P('#3F3A36'));
  ['#7A4A2E', '#3D6E9E', '#4E7A4E', '#8C8F94'].forEach((c, i) => {
    const x = -5.25 + i * 3.5;
    m.part(box(2.6, 0.08, 2.1, x, 0.02, 0.05), P(c, 0.6));
    m.part(box(0.04, 0.1, 2.1, x, 0.06, 0.05), P('#2A2A2A'));
  });
  m.part(cylX(0.06, 0.4, -6.5, 0.2, 2.35, 6), G(WIN)); // лампочка над крайнім
  return m;
}

// Хата: стіни, двосхилий дах, вікна (одне світиться), паркан-штахетник
function house(name, wall, roof, roofH = 2.2, pLit = 0.5, w = 7, d = 6) {
  return () => {
    const m = new Model(name);
    m.part(box(w, d, 2.8, 0, -d / 2, 0), P(wall));
    m.part(box(w + 0.1, d + 0.1, 0.35, 0, -d / 2, 0), P('#5A5048'));
    m.part(gable(w, d, 2.8, roofH), P(roof, 0.7));
    m.part(cylZ(0.25, 1.4, w / 2 - 1.4, -d / 2 + 1, 3.6, 6), P('#6E4B3A'));
    for (const x of [-w / 4, w / 4]) { m.part(box(1.1, 0.1, 1.2, x, 0.02, 1.1), lit(pLit)); m.part(box(1.3, 0.12, 0.12, x, 0.04, 1.0), P('#EEF1FA')); }
    for (let i = 0; i < 14; i++) m.part(box(0.1, 0.05, 1.1, -w / 2 - 0.5 + i * (w + 1) / 13, 2.5, 0), P('#7A5A3E'));
    m.part(box(w + 1, 0.06, 0.1, 0, 2.5, 0.75), P('#7A5A3E'));
    return m;
  };
}

// Хрущовка (5 поверхів): панелі, міжповерхові шви, підвіконня, балкони з огорожами, парапет даху
function khrush() {
  const m = new Model('khrush'); const L = 28, H = 13, D = 10;
  m.paintBy(box(L, D, H, 0, -D / 2, 0), [[slab(0, 0.8), P('#5E5A55')], [slab(H - 0.4, H + 1), P('#6A6660')]], P('#A8A49B'));
  seed = 11;
  const xs = spread(-12.5, 12.5, 12), zs = spread(1.4, H - 2.2, 5);
  facade(m, xs, zs, 1.2, 1.1, 0.03, 0.44);
  for (const z of zs) for (const x of xs) m.part(box(1.36, 0.14, 0.12, x, 0.06, z - 0.12), P('#8B877E')); // підвіконня
  for (const z of spread(1.0, H - 1.2, 5)) m.part(box(L + 0.08, 0.06, 0.08, 0, 0.02, z), P('#76726A')); // міжповерхові шви
  for (const x of [-7, 0, 7]) m.part(box(0.95, 0.34, H - 1, x, 0.16, 0.5), P('#8D897F')); // під'їзди-стояки
  for (const z of spread(2.6, H - 1.0, 4)) for (const x of [-10, -3.5, 3.5, 10]) {
    m.part(box(2.6, 0.9, 0.12, x, 0.45, z - 1.25), P('#7E7A71'));
    m.part(box(2.6, 0.1, 0.72, x, 0.85, z - 1.15), P('#6E6A62')); // огорожа балкона
  }
  m.part(box(L + 0.2, 0.24, 0.35, 0, 0.05, H), P('#6C6860')); // козирок даху
  m.part(cylZ(0.05, 2.2, -5, -4, H, 6), P('#4C5058')); // антена
  return m;
}
// Дев'ятиповерхівка — вища, рельєфні шви, лоджії, парапет і машинне відділення
function block9() {
  const m = new Model('block9'); const L = 16, H = 23, D = 11;
  m.paintBy(box(L, D, H, 0, -D / 2, 0), [[slab(0, 0.9), P('#4E5258')], [slab(H - 0.5, H + 2), P('#5C6066')]], P('#C2BFB6'));
  seed = 23;
  const xs = spread(-6.6, 6.6, 6), zs = spread(1.6, H - 2.4, 9);
  facade(m, xs, zs, 1.15, 1.1, 0.03, 0.42);
  for (const z of zs) {
    m.part(box(L + 0.08, 0.06, 0.08, 0, 0.02, z - 0.25), P('#8B8880'));
    for (const x of [-4.2, 4.2]) m.part(box(2.2, 0.65, 0.68, x, 0.32, z - 0.18), P('#7F7C74')); // лоджії
  }
  m.part(box(L + 0.24, D + 0.24, 0.4, 0, -D / 2, H), P('#5A5E64'));
  m.part(box(2.6, 2.6, 2.3, 3, -4, H), P('#6A6E74')); // машинне приміщення ліфта
  m.part(cylZ(0.05, 2.8, -3, -4, H, 6), P('#4A4E56'));
  return m;
}

// Дерева: органічні багатошарові крони з відтінками зелені + потовщення біля коренів
function poplar() {
  const m = new Model('poplar');
  m.part(cylZ(0.22, 2.5, 0, 0, 0, 7), P('#4A3A2E'));
  m.part('cone(0.36, 0.22, 0.8, segs=7) | move(0, 0, 0.4)', P('#3F3126'));
  for (const [dx, dy, dz, sx, sz, col] of [
    [0, 0, 4.8, 1.12, 3.6, '#1D462A'],
    [0.25, 0.15, 6.2, 0.95, 2.9, '#2A6238'],
    [-0.22, -0.18, 5.5, 0.88, 2.5, '#225230'],
    [0.05, 0.08, 8.1, 0.72, 2.1, '#327240'],
  ]) m.part(`sphere(1) | scale(${sx}, ${sx}, ${sz}) | move(${dx}, ${dy}, ${dz})`, P(col));
  return m;
}
function treeRound() {
  const m = new Model('tree_round');
  m.part(cylZ(0.24, 2.5, 0, 0, 0, 7), P('#4A3A2E'));
  m.part('cone(0.38, 0.24, 0.9, segs=7) | move(0, 0, 0.45)', P('#3E3026'));
  for (const [dx, dy, dz, r, col] of [
    [0, 0, 3.8, 2.15, '#265430'],
    [1.05, 0.65, 4.7, 1.45, '#35723C'],
    [-1.05, -0.45, 4.3, 1.38, '#204A2B'],
    [-0.35, 0.95, 4.9, 1.25, '#2D6236'],
    [0.35, -0.85, 5.1, 1.18, '#3B7B42'],
  ]) m.part(`sphere(${r}) | move(${dx}, ${dy}, ${dz})`, P(col));
  return m;
}
function spruce() {
  const m = new Model('spruce');
  m.part(cylZ(0.18, 1.3, 0, 0, 0, 6), P('#3E3026'));
  for (const [r, z, h, col] of [
    [2.1, 0.8, 2.3, '#1A3D2B'],
    [1.75, 2.1, 2.2, '#214A33'],
    [1.35, 3.3, 2.1, '#29573A'],
    [0.92, 4.5, 1.9, '#326642'],
  ]) m.part(`cone(${r}, 0.08, ${h}, segs=9) | move(0, 0, ${z + h / 2})`, P(col));
  return m;
}
function bushes() {
  const m = new Model('bushes');
  for (const [x, y, r, col] of [
    [-2.5, 0, 0.92, '#24502E'], [-1.2, 0.3, 1.12, '#306839'], [0.3, -0.1, 0.85, '#285932'],
    [1.6, 0.2, 1.05, '#2E6236'], [2.8, 0, 0.78, '#224C2C'], [-0.3, 0.45, 0.75, '#37723F'],
  ]) m.part(`sphere(${r}) | scale(1, 1, 0.72) | move(${x}, ${y}, ${r * 0.5})`, P(col));
  return m;
}

// Релейна шафа та кілометровий стовпчик — дрібниці біля самої колії
function relay() {
  const m = new Model('relay');
  m.part(box(0.9, 0.6, 1.5, 0, 0, 0.1), P('#8C939C', 0.6));
  m.part(box(1.0, 0.7, 0.08, 0, 0, 1.6), P('#6C737C', 0.6));
  m.part(box(0.7, 0.03, 0.12, 0, 0.31, 1.25), P('#FFD23F', 0.6));
  m.part(box(1.2, 0.8, 0.1, 0, 0, 0), P('#5A5E64'));
  m.part(box(0.18, 0.18, 1.3, 1.4, 0, 0), P('#EEF1FA', 0.6)); m.part(box(0.19, 0.19, 0.3, 1.4, 0, 0.9), P('#1A1C22', 0.6));
  return m;
}

// Склад із пилкоподібним дахом
function warehouse() {
  const m = new Model('warehouse'); const L = 24, D = 14, H = 6;
  m.paintBy(box(L, D, H, 0, -D / 2, 0), [[slab(0, 0.6), P('#4A3A34')]], P('#8A4A3A'));
  for (let i = 0; i < 4; i++) m.part(`${sideY([[-L / 2 + i * 6, H - 0.01], [-L / 2 + i * 6 + 6, H - 0.01], [-L / 2 + i * 6 + 6, H + 2.2]], D)} | move(0, ${-D / 2}, 0)`, P('#5A5E66', 0.7));
  facade(m, spread(-9, 9, 6), [2.6], 2.2, 1.4, 0.02, 0.35);
  m.part(box(4.2, 0.1, 4, 0, 0.02, 0), P('#3E5E7E', 0.6));
  return m;
}

// Депо: велика будівля з напівкруглим дахом і трьома воротами (усередині світло)
function depot() {
  const m = new Model('depot'); const L = 36, D = 16, H = 7.5;
  m.part(box(L, D, H, 0, -D / 2, 0), P('#9A5A44'));
  m.part(`${alongX([[-D / 2 - 0.3, H], [D / 2 + 0.3, H], [D / 2 - 1, H + 2.6], [D / 4, H + 3.8], [0, H + 4.1], [-D / 4, H + 3.8], [-D / 2 + 1, H + 2.6]], -L / 2 - 0.3, L / 2 + 0.3)} | move(0, ${-D / 2}, 0)`, P('#4A5058', 0.7));
  for (const x of [-11, 0, 11]) { m.part(box(5.2, 0.12, 6.2, x, 0.02, 0), G('#E0B070')); m.part(box(5.6, 0.18, 0.4, x, 0.06, 6.2), P('#6E3E2E')); }
  for (const x of spread(-16, 16, 9)) m.part(box(0.6, 0.2, H, x, 0.05, 0), P('#7E4636'));
  facade(m, spread(-15, 15, 8), [7.6 - 0.2], 1.6, 0.5, 0.02, 0.6);
  return m;
}

// Водонапірна башта — класика станцій (цегла, дерев'яний бак, шатровий дах)
function waterTower() {
  const m = new Model('water_tower');
  m.part(cylZ(2.4, 9, 0, 0, 0, 10), P('#9A4E3C'));
  m.part(cylZ(3.2, 3.2, 0, 0, 9, 10), P('#7A6A58'));
  m.part('cone(3.6, 0.2, 2.4, segs=10) | move(0, 0, 13.4)', P('#3A5A5A', 0.7));
  for (const z of [3, 6]) m.part(box(0.7, 0.1, 1.2, 0, 2.4, z), lit(0.6));
  m.part(box(1.2, 0.1, 2.2, 0, 2.38, 0), P('#4A3A2E'));
  return m;
}

// Пішохідний міст над коліями: настил на 8,4 м (вище контактної мережі), сходи вниз, ліхтарі
function footbridge() {
  const m = new Model('footbridge'); const Z = 8.4, SPAN = 15;
  m.part(box(2.6, SPAN * 2, 0.45, 0, 0, Z), P('#5E6874', 0.7));
  for (const s of [-1, 1]) {
    m.part(box(0.08, SPAN * 2, 1.1, s * 1.25, 0, Z + 0.45), P('#2E4A6E', 0.6));
    for (const y of [-SPAN, SPAN]) m.part(box(0.6, 0.6, Z, s * 1.0, y, 0), P('#4A5562', 0.7));
    const run = 7, ang = Math.atan2(Z, run) * 180 / Math.PI;
    m.part(`box(2.2, ${Math.hypot(Z, run)}, 0.4) | rot(${-s * ang}, 0, 0) | move(0, ${s * (SPAN + run / 2)}, ${Z / 2})`, P('#5E6874', 0.7)); // сходи
    m.part(`box(0.08, ${Math.hypot(Z, run)}, 1.0) | rot(${-s * ang}, 0, 0) | move(1.1, ${s * (SPAN + run / 2)}, ${Z / 2 + 0.7})`, P('#2E4A6E', 0.6));
  }
  for (const y of spread(-12, 12, 5)) m.part(box(0.3, 0.3, 0.12, 0, y, Z - 0.12), G(WIN2));
  m.part(box(2.7, 0.3, 0.25, 0, 0, Z + 0.3), P('#FFD23F', 0.6)); // жовта смуга посередині
  return m;
}

// Кіоск на пероні («кава») — смугаста маркіза, світле віконце
function kiosk() {
  const m = new Model('kiosk');
  m.part(box(2.6, 2.0, 2.5, 0, -1, 0), P('#2E6AA8', 0.6));
  m.part(box(1.8, 0.08, 1.0, 0, 0.02, 1.1), G(WIN2));
  for (let i = 0; i < 6; i++) m.part(`box(0.45, 0.9, 0.08) | rot(18, 0, 0) | move(${-1.125 + i * 0.45}, 0.35, 2.35)`, P(i % 2 ? '#EEF1FA' : '#FF5544', 0.6));
  return m;
}

// Сегмент перону: 20 м плит, жовта лінія безпеки, лава з ніжками, урна; навіс з балками й LED-лампами
function platform() {
  const m = new Model('platform'); const L = 20, D = 5.2, H = 1.0;
  m.paintBy(box(L, D, H, 0, -D / 2, -0.3), [[vbox(-L, L, -0.45, 0.2, H - 0.32, H), P('#FFD23F', 0.6)], [slab(-1, H - 0.34), P('#5C5650')]], P('#8A8580'));
  for (const x of spread(-8, 8, 5)) m.part(box(0.05, D, 0.02, x, -D / 2, H - 0.3), P('#6E6964'));
  m.part(box(1.8, 0.45, 0.08, -4, -3.2, H - 0.05), P('#7A5A3E'));
  m.part(box(1.8, 0.08, 0.5, -4, -3.4, H + 0.35), P('#7A5A3E'));
  for (const lx of [-4.75, -3.25]) m.part(box(0.1, 0.4, 0.26, lx, -3.2, H - 0.3), P('#2A2E38'));
  m.part(cylZ(0.22, 0.7, 5, -3.8, H - 0.3, 8), P('#3E5E3E'));
  return m;
}
function canopy() {
  const m = new Model('canopy'); const L = 20;
  for (const x of spread(-8, 8, 3)) {
    m.part(cylZ(0.14, 4.4, x, -2.6, 0.7, 8), P('#3E4A5A', 0.5));
    m.part(box(0.22, 4.0, 0.18, x, -1.5, 4.92), P('#344052', 0.5)); // поперечні ферми
  }
  m.part(`${alongX([[-3.6, 5.0], [0.6, 5.0], [0.6, 5.25], [-3.6, 5.5]], -L / 2, L / 2)}`, P('#2E3A50', 0.65));
  for (const x of spread(-7.5, 7.5, 4)) m.part(box(1.5, 0.32, 0.07, x, -1.4, 4.92), G('#FFF2C8'));
  return m;
}

// ================================================================ символи міст (вантажаться ліниво, перед під'їздом)
// Лозова: вокзал — довга жовто-біла будівля, центральна вежа з годинником і шпилем
function stationLozova() {
  const m = new Model('st_lozova'); const L = 40, D = 12;
  m.paintBy(box(L, D, 7, 0, -D / 2, 0), [[slab(0, 0.8), P('#9A8F80')], [slab(6.6, 9), P('#EDE6D8')]], P('#E8C878'));
  m.part(box(L + 0.4, D + 0.4, 0.4, 0, -D / 2, 7), P('#EDE6D8'));
  m.part(gable(L, D, 7.4, 2.4, 0.2), P('#5E6E6E', 0.7));
  m.part(box(7, D + 0.6, 10.5, 0, -D / 2, 0), P('#F0D58A'));
  m.part(box(4.4, 4.4, 4.5, 0, -2.6, 10.5), P('#F0D58A'));
  m.part(cylY(1.1, 0.12, 0, -0.35, 12.6, 16), G('#FFF2C8'));
  m.part('cone(2.4, 0.08, 4.2, segs=8) | move(0, -2.6, 17.1)', P('#3E6E6E', 0.7));
  m.part(cylZ(0.06, 1.6, 0, -2.6, 19.1, 6), P('#FFD23F', 0.5));
  facade(m, spread(-17, 17, 14).filter((x) => Math.abs(x) > 4), [1.6, 4.4], 1.3, 2.0, 0.02, 0.7);
  for (const x of [-1.6, 1.6]) m.part(box(1.4, 0.32, 4.2, x, 0.3, 1.0), G(WIN));
  return m;
}

// Харків: Держпром — конструктивістський комплекс: кілька корпусів різної висоти, з'єднаних «мостами», сітка вікон
function derzhprom() {
  const m = new Model('derzhprom');
  const blocks = [[-30, 14, 26, 18], [-14, 12, 34, 20], [0, 14, 46, 22], [14, 12, 34, 20], [30, 14, 26, 18]];
  seed = 51;
  for (const [x, w, h, d] of blocks) {
    m.paintBy(box(w, d, h, x, -d / 2, 0), [[slab(0, 1.2), P('#7A786F')]], P('#B9B6AA'));
    facade(m, spread(x - w / 2 + 1.2, x + w / 2 - 1.2, Math.round(w / 2.2)), spread(2.4, h - 2.2, Math.round(h / 3.4)), 1.25, 1.6, 0.02, 0.45);
  }
  for (const [x, z] of [[-22, 18], [-7, 26], [7, 26], [22, 18]]) m.part(box(4, 6, 4.5, x, -6, z), P('#ABA89C'));
  m.part(box(3, 3, 9, 0, -10, 46), P('#9C998E')); m.part(cylZ(0.12, 6, 0, -10, 55, 6), P('#D8D4C8')); // щогла
  m.part(cylZ(0.25, 0.25, 0, -10, 61, 6), G('#FF5544'));
  return m;
}
// Харків-Пасажирський: сталінський ампір — центральна арка-портал, вежа зі шпилем, крила
function stationKharkiv() {
  const m = new Model('st_kharkiv'); const L = 60, D = 16;
  m.paintBy(box(L, D, 11, 0, -D / 2, 0), [[slab(0, 1.0), P('#7E766A')], [slab(10.4, 12), P('#EDE6D8')]], P('#D9CBB0'));
  m.part(box(16, D + 2, 18, 0, -D / 2, 0), P('#E2D6BC'));
  m.part(`${box(9, 1, 12, 0, 1.0, 1.0)} | cut(${box(7, 3, 9.5, 0, 1.0, 1.0)})`, P('#EDE6D8'));
  m.part(box(7, 0.3, 9.5, 0, 0.9, 1.0), G(WIN)); // вітраж арки
  m.part(box(8, 8, 8, 0, -6, 18), P('#E2D6BC'));
  m.part('cone(3.6, 0.1, 9, segs=4) | rot(0, 0, 45) | move(0, -6, 30.5)', P('#C9A23A', 0.4));
  m.part(cylY(1.4, 0.15, 0, -1.95, 22.4, 16), G('#FFF2C8'));
  facade(m, spread(-28, 28, 22).filter((x) => Math.abs(x) > 9), [2.0, 5.6], 1.4, 2.6, 0.02, 0.65);
  for (const x of spread(-27, 27, 12).filter((x) => Math.abs(x) > 9)) m.part(box(0.7, 0.5, 10, x, 0.25, 0.6), P('#EDE6D8'));
  return m;
}

// Полтава: Біла альтанка — біла ротонда з колонами на пагорбі над Ворсклою
function altanka() {
  const m = new Model('altanka');
  m.part(`sphere(18) | scale(1.6, 1, 0.42) | move(0, -8, -2)`, P('#2E5A34'));
  const Z = 5.2;
  m.part(cylZ(7.2, 0.9, 0, -6, Z, 24), P('#E6E1D6', 0.6));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.part(cylZ(0.42, 6.2, Math.cos(a) * 5.8, -6 + Math.sin(a) * 5.8, Z + 0.9, 10), P('#F4F1EA', 0.5)); }
  m.part(`${cylZ(6.8, 1.2, 0, -6, Z + 7.1, 24)} | cut(${cylZ(5.2, 3, 0, -6, Z + 6.6, 24)})`, P('#F4F1EA', 0.5));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.part(cylZ(0.2, 0.3, Math.cos(a) * 6.6, -6 + Math.sin(a) * 6.6, Z + 7.0, 6), G(WIN2)); }
  return m;
}
// Полтава: Монумент Слави — колона з орлом у Корпусному саду
function columnGlory() {
  const m = new Model('column_glory');
  m.part(box(5, 5, 2.6, 0, 0, 0), P('#B8B2A4'));
  m.part(cylZ(1.2, 1.2, 0, 0, 2.6, 14), P('#3E3A34', 0.4));
  m.part(cylZ(0.95, 13, 0, 0, 3.8, 14), P('#3A3732', 0.4));
  m.part(cylZ(1.3, 0.8, 0, 0, 16.8, 14), P('#B89A4A', 0.35));
  m.part('sphere(0.8) | scale(1, 1, 1.3) | move(0, 0, 18.4)', P('#C9A23A', 0.35));
  m.part(`${box(4.2, 0.5, 1.2, 0, 0, 18.2)} | rot(0, 0, 0)`, P('#C9A23A', 0.35)); // крила
  return m;
}

// Київ: Батьківщина-мати — постать із мечем і щитом на високому постаменті (силует; без облич, стилізація)
function motherland() {
  const m = new Model('motherland'); const Z = 18;
  m.part(`${box(26, 22, 6, 0, -11, 0)}`, P('#8E8A82'));
  m.part(`cone(7.5, 5.5, ${Z - 6}, segs=12) | move(0, -11, ${6 + (Z - 6) / 2})`, P('#9E9A92'));
  const S = '#B8C0C8';
  m.part(`cone(3.8, 1.6, 15, segs=12) | move(0, -11, ${Z + 7.5})`, P(S, 0.3)); // сукня
  m.part(`cone(1.6, 1.1, 6, segs=10) | move(0, -11, ${Z + 18})`, P(S, 0.3));     // торс
  m.part(`sphere(1.05) | move(0, -11, ${Z + 22.2})`, P(S, 0.3));
  m.part(tube([[0.8, -11, Z + 20.2], [2.4, -11, Z + 23.4], [3.0, -11, Z + 27.2]], 0.55), P(S, 0.3)); // права рука вгору
  m.part(`${box(0.5, 0.25, 12, 3.1, -11, Z + 26.6)}`, P('#DDE4EA', 0.2)); // меч
  m.part(tube([[-0.9, -11, Z + 20.4], [-2.4, -10.5, Z + 22.2], [-3.4, -10.2, Z + 23.4]], 0.5), P(S, 0.3));
  m.part(`cyl(3.2, 0.5, segs=16, axis=y, at=(-4.2, -9.9, ${Z + 22.6})) | rot(0, 0, 0)`, P(S, 0.3)); // щит
  m.part(`${box(1.0, 0.1, 2.2, -4.2, -9.6, Z + 21.6)}`, P('#8E98A2', 0.3));
  return m;
}
// Київ: Арка Свободи — велика сталева райдужна арка
function arch() {
  const m = new Model('arch'); const R = 22, r = 1.4;
  const pts = Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return [Math.cos(a) * R, -6, Math.sin(a) * R * 0.9]; });
  m.part(tube(pts, r), P('#C8D0DA', 0.25));
  for (const x of [-R, R]) m.part(box(5, 5, 2, x, -6, -0.5), P('#7E7A72'));
  return m;
}
// Київ: Велика лаврська дзвіниця — ярусна, з золотою банею
function belltower() {
  const m = new Model('belltower');
  const tiers = [[13, 9], [10.5, 8], [8.5, 7], [6.5, 6]];
  let z = 0;
  tiers.forEach(([w, h], i) => {
    m.part(box(w, w, h, 0, -8, z), P(i % 2 ? '#E8E2D2' : '#F2ECDC', 0.6));
    for (const s of [-1, 1]) m.part(box(0.6, 0.6, h, s * (w / 2 - 0.4), -8 + w / 2, z), P('#A8C8B8', 0.6));
    facade(m, spread(-w / 4, w / 4, 2), [z + h * 0.35], 1.2, h * 0.45, -8 + w / 2 + 0.02, 0.5);
    z += h;
  });
  m.part(cylZ(2.6, 3, 0, -8, z, 12), P('#E8E2D2'));
  m.part(`sphere(2.9) | scale(1, 1, 1.15) | move(0, -8, ${z + 4.6})`, P('#E2B83A', 0.25));
  m.part(cylZ(0.15, 3.6, 0, -8, z + 7.6, 6), P('#E2B83A', 0.25));
  return m;
}
// Київ-Пасажирський — центральний зал із великим вікном-аркою й куполами по боках
function stationKyiv() {
  const m = new Model('st_kyiv'); const L = 64, D = 18;
  m.paintBy(box(L, D, 12, 0, -D / 2, 0), [[slab(0, 1.0), P('#7E766A')], [slab(11.4, 13), P('#F2ECDC')]], P('#E8DCC4'));
  m.part(box(20, D + 2, 20, 0, -D / 2, 0), P('#EFE4CC'));
  m.part(`${box(14, 1, 15, 0, 1.0, 2)} | cut(${box(11, 3, 12.5, 0, 1.0, 2)})`, P('#F6F0E2'));
  m.part(box(11, 0.3, 12.5, 0, 0.9, 2), G(WIN));
  for (const x of [-22, 22]) { m.part(box(7, 7, 6, x, -5, 12), P('#EFE4CC')); m.part(`sphere(3.2) | scale(1, 1, 1.2) | move(${x}, -5, 18.6)`, P('#4A8A7A', 0.4)); }
  facade(m, spread(-30, 30, 24).filter((x) => Math.abs(x) > 11), [2.2, 6.4], 1.4, 2.8, 0.02, 0.65);
  return m;
}

// Нове життя: світанкова арка з квітами над перонами (фініш)
function finishArch() {
  const m = new Model('finish_arch'); const H = 9.5;
  for (const s of [-1, 1]) m.part(box(1.0, 1.0, H, 0, s * 12.5, 0), P('#EEF1FA', 0.5));
  m.part(box(1.2, 26, 1.6, 0, 0, H), P('#EEF1FA', 0.5));
  m.part(box(1.24, 24, 1.0, 0, 0, H + 0.3), G('#FFD23F'));
  for (let i = 0; i < 18; i++) m.part(`sphere(0.45) | move(0.4, ${-11 + i * 1.3}, ${H - 0.1})`, P(['#FF5544', '#FFD23F', '#E86BD8', '#35E08B'][i % 4], 0.6));
  return m;
}

const D = (name, build, extras = {}) => ({ name, build, kind: 'world', extras });
export const GROUPS = {
  'public/models/world/common.glb': [
    D('fence_a', fenceA), D('fence_b', fenceB), D('fence_c', fenceC), D('garages', garages),
    D('house_a', house('house_a', '#7FA7C9', '#7A3A2E')), D('house_b', house('house_b', '#EDE3C8', '#5A6068', 2.0, 0.6)), D('house_c', house('house_c', '#9ABE8A', '#6E4B3A', 2.4, 0.35, 6, 5.5)),
    D('khrush', khrush), D('block9', block9), D('poplar', poplar), D('tree_round', treeRound), D('spruce', spruce), D('bushes', bushes),
    D('relay', relay), D('warehouse', warehouse), D('depot', depot), D('water_tower', waterTower), D('footbridge', footbridge),
    D('kiosk', kiosk), D('platform', platform), D('canopy', canopy),
  ],
  'public/models/world/lozova.glb': [D('st_lozova', stationLozova)],
  'public/models/world/kharkiv.glb': [D('derzhprom', derzhprom), D('st_kharkiv', stationKharkiv)],
  'public/models/world/poltava.glb': [D('altanka', altanka), D('column_glory', columnGlory)],
  'public/models/world/kyiv.glb': [D('motherland', motherland), D('arch', arch), D('belltower', belltower), D('st_kyiv', stationKyiv), D('finish_arch', finishArch)],
};
