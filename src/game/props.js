// Тонкий адаптер моделей геймплею: беремо з park.glb, якщо там уже є модель з такою назвою (s5-world може додати),
// інакше — процедурна модель тут (кілька боксів/циліндрів з кольором у вершинах, ті самі матеріали M_Paint/M_Glow).
// Формат — як у kit.js: { parts: [{ geometry, glow, matrix }], extras, box }, тож працює InstancedModel з kit.js.
import {
  BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, ConeGeometry, PlaneGeometry, BufferAttribute, Matrix4, Euler, Quaternion,
  Vector3, Color, Box3, Mesh, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, Group,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { InstancedModel } from './kit.js';

const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _s = new Vector3(1, 1, 1), _p = new Vector3(), _c = new Color();

/** Кусок моделі: геометрія + колір + положення. */
function piece(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s);
  g.applyMatrix4(_m);
  _c.set(color).convertSRGBToLinear();
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
const box = (w, h, d, color, x, y, z, rx, ry, rz) => piece(new BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
const cyl = (r1, r2, h, color, x, y, z, rx, ry, rz, seg = 10) => piece(new CylinderGeometry(r1, r2, h, seg), color, x, y, z, rx, ry, rz);

function model(paint, glow = [], extras = {}) {
  const parts = [];
  if (paint.length) parts.push({ geometry: mergeGeometries(paint), glow: false, matrix: new Matrix4() });
  if (glow.length) parts.push({ geometry: mergeGeometries(glow), glow: true, matrix: new Matrix4() });
  const b = new Box3();
  for (const p of parts) { p.geometry.computeBoundingBox(); b.union(p.geometry.boundingBox); }
  return { parts, extras, box: b };
}

// ---------------------------------------------------------------- моделі
const RED = '#E2412F', WHITE = '#EEF1FA', YELLOW = '#FFD23F', DARK = '#1A1D24', STEEL = '#3E4A63', CONCRETE = '#5E636E';

function barrierPost() { // стовпчик переїзду зліва від колії, ліхтар-мигалка
  return model([
    box(0.9, 0.12, 0.5, CONCRETE, 0, 0.06, 0),
    cyl(0.09, 0.11, 1.35, WHITE, 0, 0.68, 0), box(0.24, 0.3, 0.24, DARK, 0, 1.2, 0),
  ], [box(0.16, 0.16, 0.06, '#FF5544', 0, 1.25, -0.13)], { height: 1.4 });
}
function barrierArm() { // смугаста стріла від осі (x = 0) у +X, 2,9 м
  const paint = [];
  for (let i = 0; i < 7; i++) paint.push(box(0.42, 0.13, 0.08, i % 2 ? WHITE : RED, 0.21 + i * 0.42, 0, 0));
  paint.push(box(0.5, 0.2, 0.2, DARK, -0.15, 0, 0)); // противага
  return model(paint, [box(0.1, 0.1, 0.1, '#FF5544', 2.8, 0.08, 0)]);
}
function cart() { // дрезина: жовта платформа на колесах, важіль-«гойдалка», помаранчева мигалка; верх ≈ 1,25 м
  const paint = [
    box(1.7, 0.18, 2.4, YELLOW, 0, 0.52, 0), box(1.75, 0.08, 2.45, DARK, 0, 0.42, 0),
    box(1.5, 0.35, 0.08, YELLOW, 0, 0.78, 1.18), box(1.5, 0.35, 0.08, YELLOW, 0, 0.78, -1.18),
    box(0.12, 0.62, 0.12, DARK, 0, 0.92, 0), box(1.3, 0.07, 0.07, '#8D939E', 0, 1.22, 0, 0, 0, 0.18),
    box(0.06, 0.3, 0.06, DARK, 0.62, 1.07, 0.9),
  ];
  for (const sx of [-0.62, 0.62]) for (const sz of [-0.8, 0.8]) paint.push(cyl(0.28, 0.28, 0.12, '#2A2E36', sx, 0.28, sz, 0, 0, Math.PI / 2, 12));
  return model(paint, [box(0.14, 0.12, 0.14, '#FF9F43', 0.62, 1.27, 0.9)], { height: 1.25 });
}
function buffer() { // упор тупика: шпали-купа, рама, смугаста балка, червоний ліхтар
  const paint = [
    box(2.6, 0.45, 1.4, '#4A3B30', 0, 0.22, 0.4), box(2.2, 0.35, 1.0, '#5A4636', 0, 0.62, 0.45),
    box(0.22, 1.25, 0.22, DARK, -0.85, 0.62, 0), box(0.22, 1.25, 0.22, DARK, 0.85, 0.62, 0),
  ];
  for (let i = 0; i < 6; i++) paint.push(box(0.36, 0.34, 0.26, i % 2 ? WHITE : RED, -0.9 + i * 0.36, 1.08, -0.08));
  return model(paint, [box(0.26, 0.26, 0.08, '#FF5544', 0, 1.42, -0.15)], { height: 1.4 });
}
function tunnelPortal() { // портал: бетонна арка на всі три колії, отвір 11,4 × 5,8 м (з запасом під камеру)
  const paint = [
    box(1.6, 8.2, 1.4, CONCRETE, -6.9, 4.1, 0), box(1.6, 8.2, 1.4, CONCRETE, 6.9, 4.1, 0),
    box(15.4, 2.4, 1.4, CONCRETE, 0, 7.0, 0), box(15.8, 0.35, 1.6, '#4A4F59', 0, 8.3, 0),
  ];
  for (let i = 0; i < 9; i++) paint.push(box(1.26, 0.32, 0.1, i % 2 ? DARK : YELLOW, -5.04 + i * 1.26, 5.65, -0.72)); // смуга-попередження над отвором
  return model(paint, [box(0.5, 0.18, 0.1, '#FFCF8A', -6.9, 6.0, -0.72), box(0.5, 0.18, 0.1, '#FFCF8A', 6.9, 6.0, -0.72)], { height: 8.4 });
}
function tunnelTube() { // 10 м тунелю: стіни, стеля 5,8 м, лампи вздовж
  const paint = [
    box(0.6, 5.8, 10, '#2B2F38', -6.0, 2.9, -5), box(0.6, 5.8, 10, '#2B2F38', 6.0, 2.9, -5),
    box(12.6, 0.5, 10, '#22252D', 0, 6.05, -5), box(0.7, 0.4, 10, '#3A3F4A', -5.6, 0.2, -5), box(0.7, 0.4, 10, '#3A3F4A', 5.6, 0.2, -5),
  ];
  return model(paint, [box(0.12, 0.16, 1.6, '#FFCF8A', -5.68, 4.0, -5), box(0.12, 0.16, 1.6, '#FFCF8A', 5.68, 4.0, -5)], { height: 6.3 });
}
function bridgeTruss() { // 10 м наскрізної ферми з двох боків і зв'язки над головою
  const paint = [];
  for (const sx of [-6.5, 6.5]) {
    paint.push(box(0.35, 0.55, 10, STEEL, sx, 0.25, -5), box(0.3, 0.35, 10, STEEL, sx, 5.6, -5));
    paint.push(box(0.26, 5.5, 0.26, STEEL, sx, 2.9, 0));
    paint.push(box(0.18, 11.4, 0.18, STEEL, sx, 2.9, -5, Math.atan2(10, 5.5), 0, 0)); // розкіс
    paint.push(box(0.6, 0.12, 10, '#7C8494', sx * 0.92, 1.0, -5)); // поручень
  }
  paint.push(box(13.2, 0.22, 0.22, STEEL, 0, 5.75, 0));
  return model(paint, [], { height: 5.9 });
}
function whistle() { // «Свисток машиніста»: латунний свисток з кільцем
  return model([
    cyl(0.13, 0.13, 0.42, '#E6B54A', 0, 0, 0, 0, 0, Math.PI / 2, 14), box(0.2, 0.1, 0.14, '#E6B54A', -0.28, 0.04, 0),
    piece(new TorusGeometry(0.07, 0.022, 6, 14), '#C9CED6', 0.24, 0.12, 0), box(0.1, 0.05, 0.1, DARK, 0.02, 0.13, 0),
  ], [], { height: 0.4 });
}
function magnet() { // «Магніт»: підкова, червона з металевими кінцями
  const arc = piece(new TorusGeometry(0.22, 0.075, 8, 18, Math.PI), RED, 0, 0.06, 0);
  return model([arc, box(0.15, 0.2, 0.15, RED, -0.22, -0.06, 0), box(0.15, 0.2, 0.15, RED, 0.22, -0.06, 0),
    box(0.16, 0.12, 0.16, '#DDE3EE', -0.22, -0.22, 0), box(0.16, 0.12, 0.16, '#DDE3EE', 0.22, -0.22, 0)], [], { height: 0.5 });
}
function heart() { // «Друге дихання»: серце з двох куль і конуса
  const c = '#FF4D6A';
  return model([
    piece(new SphereGeometry(0.16, 12, 8), c, -0.11, 0.08, 0), piece(new SphereGeometry(0.16, 12, 8), c, 0.11, 0.08, 0),
    piece(new ConeGeometry(0.255, 0.36, 14), c, 0, -0.14, 0, Math.PI, 0, 0), piece(new SphereGeometry(0.05, 6, 4), '#FFD0D8', -0.15, 0.16, 0.12),
  ], [], { height: 0.5 });
}
function gift() { // «Різдвяний подарунок»: червона коробка зі золотою стрічкою й бантом
  return model([
    box(0.56, 0.5, 0.56, '#D9262B', 0, 0, 0),
    box(0.60, 0.1, 0.60, '#B91C22', 0, 0.22, 0),
  ], [
    box(0.61, 0.53, 0.12, YELLOW, 0, 0.02, 0),
    box(0.12, 0.53, 0.61, YELLOW, 0, 0.02, 0),
    piece(new TorusGeometry(0.11, 0.035, 6, 12), YELLOW, -0.11, 0.33, 0, 0, 0, 0.4),
    piece(new TorusGeometry(0.11, 0.035, 6, 12), YELLOW, 0.11, 0.33, 0, 0, 0, -0.4),
  ], { height: 0.62 });
}

const BUILDERS = { barrier_post: barrierPost, barrier_arm: barrierArm, cart, buffer_stop: buffer, tunnel_portal: tunnelPortal, tunnel_tube: tunnelTube, bridge_truss: bridgeTruss, item_whistle: whistle, item_magnet: magnet, item_heart: heart, item_gift: gift };

/** Адаптер: instanced(name, n) — з park.glb, якщо є, інакше процедурна модель. */
export function makeProps(park) {
  const cache = {};
  const get = (name) => park.models[name] || (cache[name] ||= BUILDERS[name]());
  return {
    model: get,
    instanced: (name, n) => new InstancedModel(get(name), park.materials, n),
    /** Наклейка стрілки на шпалах: криві рейки з колії в сусідню + шеврони. Звичайні меші (їх мало). */
    switchDecal() {
      const m = new Mesh(SWITCH_GEO ||= new PlaneGeometry(5.3, 12).rotateX(-Math.PI / 2).translate(1.65, 0.02, -6), switchMat());
      m.renderOrder = 1; m.visible = false;
      return m;
    },
    /** Вода під мостом обабіч насипу. */
    water() {
      const g = new Group();
      const mat = new MeshBasicMaterial({ color: 0x0b1c3a, transparent: true, opacity: 0.94 });
      for (const sx of [-1, 1]) { const w = new Mesh(new PlaneGeometry(70, 1).rotateX(-Math.PI / 2).translate(sx * 42, -0.18, -0.5), mat); g.add(w); }
      g.visible = false;
      return g;
    },
  };
}

let SWITCH_GEO = null, SWITCH_MAT = null;
function switchMat() {
  if (SWITCH_MAT) return SWITCH_MAT;
  const W = 128, H = 290, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // рейки, що відгалужуються: з лівого краю (колія) вправо-вгору (сусідня колія)
  g.lineCap = 'round'; g.strokeStyle = '#E4E8EE'; g.lineWidth = 7;
  for (const off of [-18, 18]) { // колія 1,52 м
    g.beginPath(); g.moveTo(24 + off, H); g.bezierCurveTo(24 + off, H * 0.55, 104 + off, H * 0.45, 104 + off, 0); g.stroke();
  }
  // шеврони-напрямок
  g.strokeStyle = '#FFD23F'; g.lineWidth = 13; g.shadowColor = '#FFD23F'; g.shadowBlur = 10;
  for (let i = 0; i < 3; i++) {
    const y = H * (0.75 - i * 0.22), x = 40 + i * 20;
    g.beginPath(); g.moveTo(x - 16, y + 14); g.lineTo(x + 6, y - 6); g.lineTo(x + 26, y + 6); g.stroke();
  }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  SWITCH_MAT = new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
  return SWITCH_MAT;
}
