// Мир раннера: небо, туман, свет, колеи, контактная сеть, фонари, «живой коридор» вдоль колеи и символы городов.
// Устройство и бюджеты — docs/WORLD.md. Контракт с раннером — docs/GAME.md, «Контракт мира».
//  • Повторяющееся у колеи (шпалы, рельсы, опоры, фонари) — инстансы, которые «перескакивают» за игроком.
//  • Коридор (заборы, гаражи, хаты, дома, деревья…) — чанки по 40 м: пулы InstancedModel из common.glb,
//    раскладка детерминирована номером чанка, позади — выгрузка в пул. В кадре нет аллокаций.
//  • Символы городов (Держпром, Біла альтанка, Батьківщина-мати…) — отдельные GLB, грузятся лениво за ~700 м.
import { Group, Mesh, InstancedMesh, BoxGeometry, PlaneGeometry, SphereGeometry, CylinderGeometry, BufferGeometry, Float32BufferAttribute,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, PointsMaterial, Points, Color, Fog, Vector2,
  HemisphereLight, DirectionalLight, CanvasTexture, SRGBColorSpace, LinearSRGBColorSpace, RepeatWrapping, AdditiveBlending,
  BackSide, DoubleSide, Matrix4, MathUtils, LineSegments, LineBasicMaterial, PMREMGenerator, Scene, BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINT_LIFT, RIM, loadKit, distantMaterials } from './kit.js';
import { ROUTE, FINISH_AT } from './route.js';
import { EXPRESS_BIOMES, resolveRoutePalette } from './biomes.js';
import { GRADE } from './post.js';
import { WINTER } from '../season.js';

export const LANE = 3.3;            // шаг колей, м
export const LANES = [-LANE, 0, LANE];
const SLEEPER = 0.625;              // шаг шпал; все периоды кратны ему
const VIEW = 230;                   // длина «живого» участка трассы впереди
const CHUNK = SLEEPER * 64;         // 40 м — чанк коридора (= шаг опор)
const BEHIND = 3;                   // сколько чанков держим позади игрока (на старте камера смотрит назад)

// Свет каждого города маршрута (порядок — как у ROUTE): ночь Лозової → бірюзова ніч Харкова → фіалковий передсвітанок
// Полтави → золотий світанок Києва → ранок «Нового життя». rim — контровий відблиск на формах (колір неба біля горизонту).
const PALETTES = [
  { sky: ['#03060F', '#0A1430', '#2A3C78'], fog: '#141F45', ground: '#1A2238', grass: '#1E3A2C', bed: '#4A4440',
    hemi: ['#8EA4E6', '#3A2A1E', 1.55], key: ['#FFB46A', 1.8], moon: ['#BFD0FF', 1.1], lamp: '#FFB861', stars: 1, sun: 0, rim: ['#6F8BE0', 0.35], fogNear: 40, fogFar: 240 },
  { sky: ['#020B12', '#06222C', '#17606A'], fog: '#0F3540', ground: '#162A2C', grass: '#183A30', bed: '#43494A',
    hemi: ['#86D0E2', '#1E2C28', 1.55], key: ['#BFE6FF', 1.5], moon: ['#CFF3FF', 1.15], lamp: '#D6EEFF', stars: 0.8, sun: 0, rim: ['#4FD0D8', 0.35], fogNear: 40, fogFar: 240 },
  { sky: ['#0E1238', '#3A2E66', '#D0708A'], fog: '#3E2C4E', ground: '#221C2C', grass: '#2A2E34', bed: '#463A3A',
    hemi: ['#B8A6E6', '#4A3024', 1.6], key: ['#FFA8A0', 1.6], moon: ['#FFD0E0', 0.85], lamp: '#FFC08A', stars: 0.45, sun: 0.25, rim: ['#E890B0', 0.4], fogNear: 40, fogFar: 240 },
  { sky: ['#2C4C8E', '#7D8FC8', '#FFB45C'], fog: '#C08A6A', ground: '#3A3228', grass: '#3E4A2A', bed: '#4A4034',
    hemi: ['#CFE2FF', '#6A4A2A', 1.6], key: ['#FFD39A', 2.1], moon: ['#FFE6C0', 1.1], lamp: '#FFE0A0', stars: 0.05, sun: 0.85, rim: ['#FFC27A', 0.45], fogNear: 46, fogFar: 260 },
  { sky: ['#3E7ACC', '#9CC2EC', '#FFE2A0'], fog: '#E9C8A0', ground: '#4A4630', grass: '#56702E', bed: '#5A5044',
    hemi: ['#E2EEFF', '#7A5A34', 1.7], key: ['#FFF0C8', 2.3], moon: ['#FFF6E0', 1.2], lamp: '#FFF0C0', stars: 0, sun: 1, rim: ['#FFE8B0', 0.4], fogNear: 52, fogFar: 280 },
];
export const STATIONS = ROUTE.map((r, i) => ({ ...r, ...PALETTES[i] }));
const ALL_PALETTES = [...STATIONS, ...EXPRESS_BIOMES];
export { FINISH_AT };

// ---------------------------------------------------------------- текстуры
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.22, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
export const GLOW = glowTexture();

const prng = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

// Щебінь і земля малюються на canvas ~0,1 с кожна на телефоні (CPU ×4) — це була більша частина конструктора Runner.
// Малюємо генераторами шматками (yield): bakeTextures() пече їх наперед між задачами, поки вантажаться моделі,
// а World бере готове полотно (не допечене — домальовує одразу). Порядок rnd той самий — пікселі ті самі.
function* gravelDraw(g) {
  g.fillStyle = '#626266'; g.fillRect(0, 0, 256, 256);
  const rnd = prng(7);
  for (let i = 0; i < 2200; i++) {
    const v = 88 + rnd() * 112 | 0, w = rnd() < 0.5 ? 9 : -6;
    const x = rnd() * 256, y = rnd() * 256, r = 1.6 + rnd() * 4.2;
    g.fillStyle = 'rgba(14,14,20,.58)'; g.beginPath(); g.ellipse(x + 1.1, y + 1.2, r, r * 0.72, 0, 0, 7); g.fill();
    g.fillStyle = `rgb(${v + w},${v},${v - w})`; g.beginPath(); g.ellipse(x, y, r, r * 0.72, rnd() * 3, 0, 7); g.fill();
    if (i % 440 === 439) yield;
  }
}

/** Земля у колеи: трава пятнами, утоптанные тропинки и тёмная полоса у насыпи (тень-подложка). Светлая: цвет задаёт палитра. */
function* groundDraw(g) {
  g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, 256, 256);
  const rnd = prng(19);
  for (let i = 0; i < 260; i++) {
    const v = 150 + rnd() * 90 | 0, x = rnd() * 256, y = rnd() * 256, r = 6 + rnd() * 26;
    g.fillStyle = `rgba(${v},${v + 8},${v - 6},.35)`; g.beginPath(); g.ellipse(x, y, r, r * 0.5, rnd() * 3, 0, 7); g.fill();
    if (i % 90 === 89) yield;
  }
  for (let i = 0; i < 900; i++) {
    const v = 120 + rnd() * 110 | 0; g.fillStyle = `rgba(${v},${v + 14},${v - 10},.5)`; g.fillRect(rnd() * 256, rnd() * 256, 1.5, 3);
    if (i % 300 === 299) yield;
  }
}

const GROUND = ['ground', 256, 256, groundDraw], GRAVEL = ['gravel', 256, 256, gravelDraw];
const canvases = {};
function canvasOf([key, w, h, draw]) {
  if (!canvases[key]) { const c = document.createElement('canvas'); c.width = w; c.height = h; canvases[key] = { c, steps: draw(c.getContext('2d')) }; }
  return canvases[key];
}
function baked(spec) { const e = canvasOf(spec); while (!e.steps.next().done); return e.c; }
/** Спекти полотна землі наперед, по шматку на задачу. pause — поступка потоку між шматками. */
export async function bakeTextures(pause) {
  for (const spec of [GROUND, GRAVEL]) { const e = canvasOf(spec); while (!e.steps.next().done) await pause(); }
}

function repeatTex(c, colorSpace = SRGBColorSpace) {
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = colorSpace; t.anisotropy = 4; return t;
}
function normalFromCanvas(c, strength = 2.4) {
  const w = c.width, h = c.height;
  const src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const outC = document.createElement('canvas'); outC.width = w; outC.height = h;
  const og = outC.getContext('2d'), dst = og.createImageData(w, h);
  const lum = (x, y) => {
    const i = (((y + h) % h) * w + ((x + w) % w)) * 4;
    return (src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11) / 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
    const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
    const inv = 1 / Math.hypot(-dx, -dy, 1);
    const i = (y * w + x) * 4;
    dst.data[i] = ((-dx * inv) * 0.5 + 0.5) * 255;
    dst.data[i + 1] = ((-dy * inv) * 0.5 + 0.5) * 255;
    dst.data[i + 2] = (inv * 0.5 + 0.5) * 255;
    dst.data[i + 3] = 255;
  }
  og.putImageData(dst, 0, 0);
  return repeatTex(outC, LinearSRGBColorSpace);
}
const gravelTexture = () => repeatTex(baked(GRAVEL));
const gravelNormalTexture = () => normalFromCanvas(baked(GRAVEL), 2.8);
const groundTexture = () => repeatTex(baked(GROUND));
function sleeperCanvas() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d'), rnd = prng(31);
  g.fillStyle = '#c8c4be'; g.fillRect(0, 0, 128, 32);
  for (let y = 0; y < 32; y += 2) { const v = 165 + rnd() * 60 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(0, y, 128, 1.5); }
  for (const px of [18, 92]) { // сталеві підкладки кріплення рейок + болти
    g.fillStyle = '#5a606c'; g.fillRect(px, 2, 18, 28);
    g.fillStyle = '#2d3138'; g.fillRect(px + 2, 5, 4, 4); g.fillRect(px + 12, 23, 4, 4);
  }
  return c;
}
function coneTexture() {
  const c = document.createElement('canvas'); c.width = 32; c.height = 128;
  const g = c.getContext('2d');
  const r = g.createLinearGradient(0, 0, 0, 128);
  r.addColorStop(0, 'rgba(255,255,255,0.55)'); r.addColorStop(0.35, 'rgba(255,255,255,0.16)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 32, 128);
  return new CanvasTexture(c);
}

/** Поперечный градиент: тёмная середина, прозрачные края (тень-подложка вдоль насыпи). */
function stripTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 4;
  const g = c.getContext('2d'); const r = g.createLinearGradient(0, 0, 64, 0);
  r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.5, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 4);
  return new CanvasTexture(c);
}

export function signTexture(text, sub = '') {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#16307a'; g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = '#eef1fa'; g.lineWidth = 10; g.strokeRect(14, 14, 996, 228);
  g.fillStyle = '#eef1fa'; g.textAlign = 'center';
  const size = text.length > 8 ? 104 : 128;
  g.font = `800 ${size}px 'Fixel Display', Arial, sans-serif`; g.fillText(text.toUpperCase(), 512, sub ? 150 : 168);
  if (sub) { g.font = "600 40px 'Fixel Text', Arial, sans-serif"; g.fillText(sub, 512, 212); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------------------------------------------------------------- набор окружения
// Модели коридора (tools/forma/world.mjs → public/models/world/common.glb) и сколько копий может стоять одновременно.
const PROPS = {
  fence_a: 30, fence_b: 30, fence_c: 30, garages: 8, house_a: 12, house_b: 12, house_c: 12, khrush: 18, block9: 26,
  poplar: 40, tree_round: 40, spruce: 40, bushes: 34, relay: 12, warehouse: 6, depot: 2, water_tower: 2,
  footbridge: 2, kiosk: 6, platform: 20, canopy: 12,
};
// символы городов: где стоят (d — метры маршрута, x — сбоку, rot — поворот), из какого файла
const LANDMARKS = [
  // символ стоит «по курсу» за станцией (|x| / расстояние ≤ 0,3 — влезает и в портретный кадр телефона) и растёт на подходе
  { file: 'lozova', name: 'st_lozova', d: 0, x: -21, rot: 0 },
  { file: 'kharkiv', name: 'derzhprom', d: 750 + 280, x: -34, rot: 0.2 },
  { file: 'kharkiv', name: 'st_kharkiv', d: 750, x: 22, rot: Math.PI },
  { file: 'poltava', name: 'altanka', d: 1500 + 250, x: -22, rot: 0.1 },
  { file: 'poltava', name: 'column_glory', d: 1500 + 25, x: 26, rot: Math.PI },
  { file: 'kyiv', name: 'motherland', d: 2200 + 280, x: -24, rot: 0.15 },
  { file: 'kyiv', name: 'arch', d: 2200 + 130, x: 30, rot: Math.PI - 0.2 },
  { file: 'kyiv', name: 'st_kyiv', d: 2200, x: -22, rot: 0 },
  { file: 'kyiv', name: 'belltower', d: 2200 + 420, x: 30, rot: Math.PI - 0.2 },
  { file: 'kyiv', name: 'finish_arch', d: FINISH_AT + 6, x: 0, rot: 0 },
];
const LOAD_AHEAD = 700; // за сколько метров до символа начинаем грузить его файл
const PAL_LEAD = 220;   // за сколько метров до станции начинается переход к палитре её города

// ---------------------------------------------------------------- коридор: что ставить
const urbanAt = (d) => { // 0 — поле, 1 — город: близость к ближайшей станции
  let best = 1e9; for (const s of ROUTE) best = Math.min(best, Math.abs(d - s.at));
  return MathUtils.clamp(1 - (best - 120) / 300, 0, 1);
};
const nearStation = (d) => ROUTE.some((s) => d > s.at - 110 && d < s.at + 70);

export class World {
  constructor(scene, park, { reduced = false } = {}) {
    this.scene = scene; this.park = park; this.reduced = reduced;
    this.root = new Group(); scene.add(this.root);
    this.pal = 0; this.palFrom = 0; this.palTo = 0; this.palT = 1; this.palDur = 4.0;
    this.biomeLock = null; this.weather = null;
    this.darkK = 0;
    this.baseHemi = 1.55; this.baseKey = 1.8; this.baseMoon = 1.1;
    this.baseFogNear = 40; this.baseFogFar = 240;
    this.baseFogCol = new Color(0x141f45); this.darkFogCol = new Color(0x03060f);
    this.baseHaloOp = 0.85; this.basePoolOp = 0.42; this.baseConeOp = 0.24;
    this.colors = {
      skyTop: new Color(), skyMid: new Color(), skyHor: new Color(), fog: new Color(), ground: new Color(), grass: new Color(), bed: new Color(),
      hemiSky: new Color(), hemiGround: new Color(), key: new Color(), moon: new Color(), lamp: new Color(), rim: new Color(),
    };
    this.tmpA = new Color(); this.tmpB = new Color();
    this.buildLights(); this.buildSky(); this.buildGround(); this.buildTrack(); this.buildCatenary(); this.buildLamps();
    this.stationObj = null; this.stationIdx = -1;
    this.chunks = new Map(); this.chunkFree = []; this.lastZ = 1e9;
    this.props = null; this.landmarks = new Map(); this.cityKits = {};
    // набор коридора — тем же материалом, что поезда (одни шейдеры), грузится параллельно с остальным
    this.propsReady = loadKit(new URL('/models/world/common.glb', location.href).href, { materials: park.materials })
      .then((kit) => this.buildProps(kit)).catch((e) => console.warn('world: common.glb', e));
    this.applyPalette(0, 0, 1);
  }

  buildEnv(renderer) {
    if (!renderer) return;
    try {
      const pmrem = new PMREMGenerator(renderer);
      const env = new Scene();
      const sky = new Mesh(new BoxGeometry(20, 20, 20), new MeshBasicMaterial({ color: 0x162448, side: BackSide }));
      const top = new Mesh(new PlaneGeometry(12, 12), new MeshBasicMaterial({ color: 0x3f64b8, side: DoubleSide }));
      top.rotation.x = Math.PI / 2; top.position.y = 8;
      const warmL = new Mesh(new PlaneGeometry(6, 3), new MeshBasicMaterial({ color: 0xffb861, side: DoubleSide }));
      warmL.position.set(-7, 2.5, -2); warmL.rotation.y = Math.PI / 2;
      const warmR = new Mesh(new PlaneGeometry(6, 3), new MeshBasicMaterial({ color: 0xffd28a, side: DoubleSide }));
      warmR.position.set(7, 2.5, -2); warmR.rotation.y = -Math.PI / 2;
      env.add(sky, top, warmL, warmR);
      const rt = pmrem.fromScene(env, 0.04);
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = 0.72;
      pmrem.dispose();
      [sky, top, warmL, warmR].forEach((m) => { m.geometry.dispose(); m.material.dispose(); });
    } catch { /* fallback без environment */ }
  }

  buildLights() {
    this.hemi = new HemisphereLight(0xffffff, 0x222222, 1); this.scene.add(this.hemi);
    this.key = new DirectionalLight(0xffffff, 1);
    this.key.position.set(11, 15, 6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(512, 512);
    const sc = this.key.shadow.camera;
    sc.left = -15; sc.right = 15; sc.top = 18; sc.bottom = -12; sc.near = 1; sc.far = 62;
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.035;
    this.scene.add(this.key); this.scene.add(this.key.target);
    this.moon = new DirectionalLight(0xffffff, 1); this.moon.position.set(-8, 14, 8); this.scene.add(this.moon); this.scene.add(this.moon.target);
    this.scene.fog = new Fog(0x000000, 30, 150);
  }

  buildSky() {
    // небо: три цвета по высоте, свечение у горизонта со стороны солнца/города, луна, лёгкие полосы облаков
    this.skyMat = new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new Color() }, mid: { value: new Color() }, hor: { value: new Color() }, sun: { value: 0 }, moonK: { value: 1 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform float sun; uniform float moonK; varying vec3 vP;
        void main(){ float h = vP.y; vec3 c = h < 0.12 ? mix(hor, mid, smoothstep(-0.05, 0.12, h)) : mix(mid, top, smoothstep(0.12, 0.6, h));
          float ahead = smoothstep(0.2, -0.9, vP.z);
          float glow = pow(max(0.0, 1.0 - length(vec2(vP.x * 0.9, (vP.y - 0.02) * 2.2))), 6.0) * sun * ahead;
          c += vec3(1.0, 0.78, 0.45) * glow;
          float band = smoothstep(0.35, 0.0, abs(h - 0.05)) * 0.12 * (1.0 - sun * 0.5);
          c += hor * band * ahead;
          float cl = sin(vP.x * 9.0 + sin(vP.z * 5.0) * 1.7) * sin(vP.z * 7.0 - vP.x * 3.0);
          c = mix(c, mix(c, hor, 0.35), smoothstep(0.55, 0.95, cl) * smoothstep(0.08, 0.2, h) * smoothstep(0.55, 0.25, h));
          vec3 md = normalize(vec3(0.45, 0.42, -0.79));
          float m = dot(vP, md);
          c += vec3(0.92, 0.95, 1.0) * (smoothstep(0.9993, 0.99955, m) + pow(max(m, 0.0), 300.0) * 0.35) * moonK;
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.sky = new Mesh(new SphereGeometry(420, 24, 12), this.skyMat); this.sky.renderOrder = -2; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    const pts = []; const rnd = prng(11);
    for (let i = 0; i < 520; i++) {
      const th = rnd() * Math.PI * 2, ph = Math.acos(0.1 + rnd() * 0.9);
      pts.push(Math.sin(ph) * Math.cos(th) * 400, Math.cos(ph) * 400, Math.sin(ph) * Math.sin(th) * 400);
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.starMat = new PointsMaterial({ color: 0xdfe6ff, size: 2.0, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false });
    this.stars = new Points(g, this.starMat); this.stars.frustumCulled = false; this.scene.add(this.stars);
  }

  buildGround() {
    const gtex = groundTexture(); gtex.repeat.set(26, (VIEW + 120) / 16);
    this.groundMat = new MeshStandardMaterial({ map: gtex, color: 0x111111, roughness: 0.96, metalness: 0.0 });
    this.ground = new Mesh(new PlaneGeometry(420, VIEW + 120), this.groundMat);
    this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.34; this.ground.receiveShadow = true; this.root.add(this.ground);
    const tex = gravelTexture(); tex.repeat.set(6, (VIEW + 60) / 2.5);
    const ntex = gravelNormalTexture(); ntex.repeat.set(6, (VIEW + 60) / 2.5);
    this.bedMat = new MeshStandardMaterial({ map: tex, normalMap: ntex, normalScale: new Vector2(1.15, 1.15), color: 0x888888, roughness: 0.92, metalness: 0.04 });
    this.bed = new Mesh(new PlaneGeometry(LANE * 3 + 3.2, VIEW + 60), this.bedMat);
    this.bed.rotation.x = -Math.PI / 2; this.bed.position.y = -0.24; this.bed.receiveShadow = true; this.root.add(this.bed);
    const slope = new Mesh(new PlaneGeometry(2.4, VIEW + 60), this.bedMat);
    for (const sx of [-1, 1]) {
      const m = slope.clone(); m.position.set(sx * ((LANE * 3 + 3.2) / 2 + 1.15), 0, -0.38); m.rotation.set(0, sx * 0.32, 0); m.receiveShadow = true; this.bed.add(m);
    }
    // тень-подложка у подножия насыпи: тёмная мягкая полоса, «сажает» насыпь на землю
    this.aoMat = new MeshBasicMaterial({ color: 0x000000, map: stripTexture(), transparent: true, opacity: 0.5, depthWrite: false });
    const ao = new PlaneGeometry(7, VIEW + 60); // в локальных осях насыпи: XY — горизонталь, z — вверх
    for (const sx of [-1, 1]) { const m = new Mesh(ao, this.aoMat); m.position.set(sx * 8.4, 0, -0.085); this.bed.add(m); }
  }

  buildTrack() {
    const n = Math.ceil((VIEW + 60) / SLEEPER);
    const sc = sleeperCanvas();
    const sleeperMat = new MeshStandardMaterial({ map: repeatTex(sc), normalMap: normalFromCanvas(sc, 1.8), normalScale: new Vector2(0.85, 0.85), color: 0xffffff, roughness: 0.82, metalness: 0.12 });
    this.sleepers = new InstancedMesh(new BoxGeometry(2.5, 0.14, 0.24), sleeperMat, n * 3);
    this.sleepers.receiveShadow = true;
    const m = new Matrix4(), col = new Color();
    // шпали не однакові: дерево старе й нове, бетонні — сірі. Візерунок з періодом 20 шпал = крок «перескоку» колії
    const TONE_SEQ = [0, 1, 0, 2, 4, 0, 1, 3, 0, 4, 1, 0, 2, 0, 4, 1, 0, 3, 2, 0];
    const tones = [0x6b5646, 0x5a4a3e, 0x74655a, 0x6c6d73, 0x625244];
    let k = 0;
    LANES.forEach((x, l) => { for (let i = 0; i < n; i++) {
      m.makeTranslation(x, -0.17, -i * SLEEPER + 40); this.sleepers.setMatrixAt(k, m);
      this.sleepers.setColorAt(k++, col.set(tones[TONE_SEQ[(i + l * 7) % 20]]));
    } });
    this.sleepers.frustumCulled = false;
    const rails = [];
    for (const x of LANES) for (const dx of [-0.76, 0.76]) {
      const b = new BoxGeometry(0.09, 0.15, VIEW + 60); b.translate(x + dx, -0.075, -(VIEW + 60) / 2 + 40); rails.push(b);
      const f = new BoxGeometry(0.16, 0.04, VIEW + 60); f.translate(x + dx, -0.13, -(VIEW + 60) / 2 + 40); rails.push(f);
    }
    this.rails = new Mesh(mergeGeometries(rails), new MeshStandardMaterial({ color: 0xd8e0f0, metalness: 0.92, roughness: 0.16 }));
    this.rails.receiveShadow = true;
    this.rails.frustumCulled = false;
    this.track = new Group(); this.track.add(this.sleepers, this.rails); this.root.add(this.track);
  }

  buildCatenary() {
    this.mastPeriod = CHUNK; // 40 м
    const per = Math.ceil((VIEW + 80) / this.mastPeriod) + 1;
    this.masts = this.park.instanced('catenary_mast', per * 2);
    this.catenary = new Group(); this.catenary.add(this.masts.object);
    for (let i = 0; i < per; i++) for (const sx of [-1, 1]) {
      const id = this.masts.take();
      this.masts.set(id, sx * (LANE * 1.5 + 2.4), 0, 40 - i * this.mastPeriod, sx > 0 ? Math.PI : 0, 1);
    }
    // провода — тонкими линиями (1 px на любом расстоянии): раньше брусья над камерой рисовались жирными полосами через небо.
    // Контактный провод зигзагом между опорами (как в жизни), несущий трос провисает цепной линией
    const pts = [], L = VIEW + 80, seg = this.mastPeriod / 4;
    for (const x of LANES) for (let z = 40; z > 40 - L; z -= seg) {
      const z2 = z - seg, t1 = ((40 - z) % this.mastPeriod) / this.mastPeriod, t2 = ((40 - z2) % this.mastPeriod || this.mastPeriod) / this.mastPeriod;
      pts.push(x, 6.0, z, x, 6.0, z2);
      pts.push(x, 6.95 - Math.sin(t1 * Math.PI) * 0.55, z, x, 6.95 - Math.sin(t2 * Math.PI) * 0.55, z2);
      pts.push(x, 6.95 - Math.sin(t1 * Math.PI) * 0.55, z, x, 6.02, z); // струны
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.wireMat = new LineBasicMaterial({ color: 0x0b1230, transparent: true, opacity: 0.85 });
    this.wires = new LineSegments(g, this.wireMat); this.wires.frustumCulled = false;
    if (WINTER) {
      const gPos = [], gCol = [], pal = [0xffd23f, 0xff9f43, 0xff5544, 0x35e08b], tc = new Color();
      let ci = 0;
      for (let z = 40; z > 40 - L; z -= this.mastPeriod) {
        for (let b = 0; b <= 10; b++) {
          const u = b / 10, x = MathUtils.lerp(-8.8, 8.8, u), y = 6.35 - Math.sin(u * Math.PI) * 0.95;
          gPos.push(x, y, z);
          tc.setHex(pal[ci++ % pal.length]);
          gCol.push(tc.r, tc.g, tc.b);
        }
        for (const sx of [-13.2, 13.2]) {
          for (let h = 0; h < 3; h++) {
            gPos.push(sx, 2.1 + h * 0.95, z - 12);
            tc.setHex(pal[(ci + h) % pal.length]);
            gCol.push(tc.r, tc.g, tc.b);
          }
        }
      }
      const gg = new BufferGeometry();
      gg.setAttribute('position', new Float32BufferAttribute(gPos, 3));
      gg.setAttribute('color', new Float32BufferAttribute(gCol, 3));
      this.garlands = new Points(gg, new PointsMaterial({
        map: GLOW, size: 0.72, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, opacity: 0.95,
      }));
      this.garlands.frustumCulled = false;
      this.catenary.add(this.garlands);
    }
    this.root.add(this.catenary, this.wires);
  }

  buildLamps() {
    this.lampPeriod = SLEEPER * 96; // 60 м: пара фонарей слева/справа со сдвигом
    const per = Math.ceil((VIEW + 80) / this.lampPeriod) + 1;
    this.lamps = this.park.instanced('lamp_post', per * 2);
    this.lampGroup = new Group(); this.lampGroup.add(this.lamps.object);
    const pos = [];
    for (let i = 0; i < per; i++) for (const sx of [-1, 1]) {
      const z = 40 - i * this.lampPeriod - (sx > 0 ? this.lampPeriod / 2 : 0);
      const id = this.lamps.take();
      const x = sx * (LANE * 1.5 + 5.6);
      this.lamps.set(id, x, 0, z, sx > 0 ? Math.PI : 0, 1);
      pos.push(x - sx * 0.95, 5.12, z);
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    this.haloMat = new PointsMaterial({ map: GLOW, size: 7.5, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.85 });
    this.halos = new Points(g, this.haloMat); this.halos.frustumCulled = false;
    this.lampGroup.add(this.halos);
    this.poolMat = new MeshBasicMaterial({ map: GLOW, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.28 });
    const pool = new PlaneGeometry(15, 15); pool.rotateX(-Math.PI / 2);
    const pools = [];
    for (let i = 0; i < pos.length; i += 3) { const p = pool.clone(); p.translate(pos[i] * 0.62, -0.2, pos[i + 2]); pools.push(p); }
    this.lampGroup.add(new Mesh(mergeGeometries(pools), this.poolMat)); // одним вызовом вместо десятка
    this.lampGroup.children.at(-1).frustumCulled = false;
    // об'ємні світлові конуси під ліхтарями — одним merge-мешем (0 зайвих draw call)
    this.coneMat = new MeshBasicMaterial({
      map: coneTexture(), color: 0xffd28a, transparent: true, opacity: 0.24,
      depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    });
    const cone = new CylinderGeometry(0.22, 2.85, 5.1, 10, 1, true);
    const cones = [];
    for (let i = 0; i < pos.length; i += 3) { const c = cone.clone(); c.translate(pos[i], 2.55, pos[i + 2]); cones.push(c); }
    const coneMesh = new Mesh(mergeGeometries(cones), this.coneMat);
    coneMesh.frustumCulled = false;
    this.lampGroup.add(coneMesh);
    // пилинки у повітрі під ліхтарями — глибина простору на 0,1 мс CPU; у біомах перетворюються на іскри/жар/попіл
    const DN = 160, dr = prng(53);
    this.dustPos = new Float32Array(DN * 3);
    this.dustCol = new Float32Array(DN * 3);
    this.dustPhase = new Float32Array(DN);
    const baseDust = new Color(0xffdca8);
    for (let i = 0; i < DN; i++) {
      const i3 = i * 3;
      this.dustPos[i3] = (dr() - 0.5) * 26;
      this.dustPos[i3 + 1] = 0.5 + dr() * 6.5;
      this.dustPos[i3 + 2] = 40 - dr() * (VIEW + 80);
      this.dustCol[i3] = baseDust.r;
      this.dustCol[i3 + 1] = baseDust.g;
      this.dustCol[i3 + 2] = baseDust.b;
      this.dustPhase[i] = dr() * Math.PI * 2;
    }
    const dg = new BufferGeometry();
    dg.setAttribute('position', new BufferAttribute(this.dustPos, 3));
    dg.setAttribute('color', new BufferAttribute(this.dustCol, 3));
    this.dustMat = new PointsMaterial({ map: GLOW, color: 0xffffff, vertexColors: true, size: 0.22, transparent: true, opacity: 0.35, depthWrite: false, blending: AdditiveBlending });
    this.dust = new Points(dg, this.dustMat); this.dust.frustumCulled = false;
    this.root.add(this.lampGroup, this.dust);
    if (!this.reduced) {
      const SN = 280, sr = prng(79);
      this.snowPos = new Float32Array(SN * 3);
      this.snowPhase = new Float32Array(SN);
      for (let i = 0; i < SN; i++) {
        this.snowPos[i * 3] = (sr() - 0.5) * 28;
        this.snowPos[i * 3 + 1] = 0.4 + sr() * 11.6;
        this.snowPos[i * 3 + 2] = 8 - sr() * 83;
        this.snowPhase[i] = sr() * Math.PI * 2;
      }
      const sg = new BufferGeometry();
      sg.setAttribute('position', new BufferAttribute(this.snowPos, 3));
      this.snowMat = new PointsMaterial({ map: GLOW, color: 0xeef6ff, size: 0.28, transparent: true, opacity: 0.78, depthWrite: false, blending: AdditiveBlending });
      this.snow = new Points(sg, this.snowMat);
      this.snow.visible = WINTER;
      this.snow.frustumCulled = false;
      this.scene.add(this.snow);
    }
  }

  setSnow(on) {
    if (!this.snow) return;
    if (this.biomeLock && this.weather) this.snow.visible = !!on && !this.reduced && !!this.weather.snowOn;
    else this.snow.visible = !!on && !this.reduced;
  }

  /** Застосовує атмосферні частинки біому (іскри, жар, сяйво, злива, попіл) без нових алокацій. */
  applyWeather(biome) {
    const w = biome?.weather || null;
    this.weather = w;
    if (this.snow && this.snowMat) {
      if (w) {
        this.snowMat.color.set(w.snowColor || '#eef6ff');
        this.snowMat.size = w.snowSize ?? 0.28;
        this.snowMat.opacity = w.snowOpacity ?? 0.8;
        this.snow.visible = !this.reduced && !!w.snowOn;
      } else {
        this.snowMat.color.set(0xeef6ff);
        this.snowMat.size = 0.28;
        this.snowMat.opacity = 0.78;
        this.snow.visible = WINTER && !this.reduced;
      }
    }
    if (this.dust && this.dustMat && this.dustCol) {
      const cA = this.tmpA.set(w?.dustColor || 0xffdca8);
      const cB = this.tmpB.set(w?.dustAltColor || w?.dustColor || 0xffdca8);
      for (let i = 0; i < this.dustPhase.length; i++) {
        const i3 = i * 3;
        const c = (i & 1) === 0 ? cA : cB;
        this.dustCol[i3] = c.r;
        this.dustCol[i3 + 1] = c.g;
        this.dustCol[i3 + 2] = c.b;
      }
      this.dust.geometry.attributes.color.needsUpdate = true;
      this.dustMat.size = w?.dustSize ?? 0.22;
      if (w) this.dustMat.opacity = w.dustOpacity ?? 0.7;
    }
  }

  /** Блокує або знімає біом Експресу: станції маршруту не перебивають його палітру й погоду. */
  setBiome(biome, { instant = false } = {}) {
    if (biome) {
      this.biomeLock = biome;
      this.palDur = 2.0;
      this.goTo(biome.paletteIdx, instant);
      this.applyWeather(biome);
    } else {
      this.biomeLock = null;
      this.palDur = 4.0;
      this.applyWeather(null);
    }
  }

  // ---------------------------------------------------------------- коридор
  buildProps(kit) {
    this.propKit = kit;
    this.props = {};
    this.propGroup = new Group(); this.root.add(this.propGroup);
    for (const [name, n] of Object.entries(PROPS)) { this.props[name] = kit.instanced(name, n); this.propGroup.add(this.props[name].object); }
    this.lastZ = 1e9; // перестроить коридор
    if (this.stationIdx >= 0) this.station(this.stationIdx, this.park); // перон из моделей вместо запасного
  }

  /** Поставить экземпляр в чанк: x — сбоку (знак = сторона), фасад к колее. */
  put(ch, name, x, z, { rot = 0, scale = 1, y = 0 } = {}) {
    const pool = this.props[name]; const i = pool.take(); if (i === null) return;
    pool.set(i, x, y, z, (x > 0 ? Math.PI : 0) + rot, scale);
    ch.slots.push(pool, i);
  }

  spawnChunk(k) {
    const ch = this.chunkFree.pop() || { slots: [] };
    ch.k = k; this.chunks.set(k, ch);
    // k бывает < 0 (позади старта): сдвиг держит зерно ГПСЧ положительным
    const d0 = k * CHUNK, rnd = prng((k + 1000) * 7919 + 13), u = urbanAt(d0 + CHUNK / 2), st = nearStation(d0 + CHUNK / 2);
    const z = (d) => -(d0 + d);
    for (const s of [-1, 1]) {
      // дрібниці біля колії: релейна шафа, кущі
      if (rnd() < 0.35) this.put(ch, 'relay', s * 9.4, z(4 + rnd() * 30));
      if (st) {
        // перон з навісом — у station(); за пероном: привокзальна площа — дерева, хрущовки, далі місто
        for (let i = 0; i < 3; i++) this.put(ch, i % 2 ? 'poplar' : 'tree_round', s * (16 + rnd() * 5), z(4 + i * 13 + rnd() * 4), { rot: rnd() * 6, scale: 0.9 + rnd() * 0.3 });
        if (rnd() < 0.6) this.put(ch, rnd() < 0.5 ? 'khrush' : 'block9', s * (34 + rnd() * 10), z(20), { rot: (rnd() - 0.5) * 0.2 });
        this.put(ch, 'block9', s * (60 + rnd() * 40), z(rnd() * CHUNK), { rot: (rnd() - 0.5) * 0.6, scale: 1 + rnd() * 0.5 });
        continue;
      }
      // ближня смуга: паркан із графіті (суцільно на 2–5 сегментів) або кущі з деревами — порожньо не буває
      const r1 = rnd();
      if (r1 < 0.3 + u * 0.4) {
        const n = 2 + (rnd() * 4 | 0), start = rnd() * (CHUNK - n * 8);
        const kinds = ['fence_a', 'fence_b', 'fence_c'];
        for (let i = 0; i < n; i++) this.put(ch, kinds[(k + i + (s > 0 ? 1 : 0)) % 3], s * 12.6, z(start + 4 + i * 8));
      } else {
        this.put(ch, 'bushes', s * (11.8 + rnd() * 2), z(rnd() * 18), { rot: rnd() * 0.4 });
        this.put(ch, 'bushes', s * (12.2 + rnd() * 2), z(20 + rnd() * 18), { rot: rnd() * 0.4, scale: 0.8 + rnd() * 0.4 });
        this.put(ch, rnd() < (WINTER ? 0.72 : 0.5) ? 'spruce' : 'poplar', s * (13.5 + rnd() * 4), z(rnd() * CHUNK), { rot: rnd() * 6, scale: 0.85 + rnd() * 0.35 });
      }
      // середня смуга: що за парканом — село, гаражі/склади чи місто. Перед символом міста — лише низьке, щоб його було видно
      const r2 = rnd();
      const open = LANDMARKS.some((lm) => Math.sign(lm.x) === s && Math.abs(lm.x) > 15 && d0 + CHUNK > lm.d - 240 && d0 < lm.d + 30);
      if (open) {
        this.put(ch, 'tree_round', s * (19 + rnd() * 6), z(rnd() * CHUNK), { rot: rnd() * 6, scale: 0.8 + rnd() * 0.3 });
        continue;
      }
      if (r2 < 0.45 - u * 0.25) { // приватний сектор
        const kinds = ['house_a', 'house_b', 'house_c'];
        for (let i = 0; i < 3; i++) if (rnd() < 0.8) this.put(ch, kinds[(rnd() * 3) | 0], s * (19 + rnd() * 4), z(6 + i * 13), { rot: (rnd() - 0.5) * 0.25 });
        this.put(ch, 'tree_round', s * (27 + rnd() * 5), z(rnd() * CHUNK), { rot: rnd() * 6, scale: 0.8 + rnd() * 0.4 });
      } else if (r2 < 0.7) { // промзона
        if (rnd() < 0.55) this.put(ch, 'garages', s * 17, z(10 + rnd() * 20));
        else this.put(ch, 'warehouse', s * 22, z(14 + rnd() * 12));
        if (rnd() < 0.5) this.put(ch, 'poplar', s * (30 + rnd() * 4), z(rnd() * CHUNK), { scale: 1.1 });
      } else if (r2 < 0.7 + u * 0.3 + 0.08) { // місто: хрущовки ближче, дев'ятиповерхівки далі
        this.put(ch, 'khrush', s * (24 + rnd() * 6), z(20), { rot: (rnd() - 0.5) * 0.1 });
      } else { // лісосмуга
        const trees = WINTER ? ['spruce', 'spruce', 'tree_round', 'poplar'] : ['spruce', 'tree_round', 'poplar'];
        for (let i = 0; i < 4; i++) this.put(ch, trees[(rnd() * trees.length) | 0], s * (17 + rnd() * 12), z(rnd() * CHUNK), { rot: rnd() * 6, scale: 0.8 + rnd() * 0.5 });
      }
      // дальній план: силует міста (у тумані), щільніший біля станцій
      if (rnd() < 0.25 + u * 0.6) this.put(ch, rnd() < 0.55 ? 'block9' : 'khrush', s * (52 + rnd() * 50), z(rnd() * CHUNK), { rot: (rnd() - 0.5) * 0.6, scale: 1 + rnd() * 0.5 });
    }
    // пішохідний міст — подія раз на ~600 м поза станціями
    if (!st && k % 15 === 7) this.put(ch, 'footbridge', 0, z(20));
  }

  freeChunk(ch) {
    for (let i = 0; i < ch.slots.length; i += 2) ch.slots[i].release(ch.slots[i + 1]);
    ch.slots.length = 0; this.chunks.delete(ch.k); this.chunkFree.push(ch);
  }

  updateCorridor(z) {
    if (!this.props) return;
    const d = -z;
    if (Math.abs(z - this.lastZ) > 60) for (const ch of [...this.chunks.values()]) this.freeChunk(ch); // телепорт / новый забег
    this.lastZ = z;
    const k0 = Math.floor(d / CHUNK) - BEHIND, k1 = Math.floor((d + VIEW - 20) / CHUNK);
    for (const ch of this.chunks.values()) if (ch.k < k0 || ch.k > k1) this.freeChunk(ch);
    let spawned = 0; // не больше двух чанков за кадр: без пиков
    for (let k = k0; k <= k1 && spawned < 2; k++) if (!this.chunks.has(k)) { this.spawnChunk(k); spawned++; }
  }

  // ---------------------------------------------------------------- символы городов
  updateLandmarks(d) {
    for (const lm of LANDMARKS) {
      const near = d > lm.d - LOAD_AHEAD && d < lm.d + 260;
      if (near && !this.cityKits[lm.file]) {
        this.cityKits[lm.file] = loadKit(new URL(`/models/world/${lm.file}.glb`, location.href).href, { materials: (this.lmMats ??= distantMaterials()) })
          .then((kit) => (this.cityKits[lm.file] = kit)).catch(() => (this.cityKits[lm.file] = null));
      }
      const kit = this.cityKits[lm.file];
      let obj = this.landmarks.get(lm);
      if (near && kit && !kit.then && !obj) {
        obj = kit.mesh(lm.name); obj.position.set(lm.x, 0, -lm.d); obj.rotation.y = lm.rot; // фасад моделей — в +X
        for (const c of obj.children) c.frustumCulled = true;
        this.landmarks.set(lm, obj);
      }
      if (obj) { const want = near; if (want && !obj.parent) this.root.add(obj); else if (!want && obj.parent) this.root.remove(obj); }
    }
  }

  /** Перекраска: из палитры a в b, t — 0..1 */
  applyPalette(a, b, t) {
    const A = ALL_PALETTES[MathUtils.clamp(a, 0, ALL_PALETTES.length - 1)];
    const B = ALL_PALETTES[MathUtils.clamp(b, 0, ALL_PALETTES.length - 1)];
    const c = this.colors;
    const mix = (out, x, y) => out.set(x).lerp(this.tmpB.set(y), t);
    mix(c.skyTop, A.sky[0], B.sky[0]); mix(c.skyMid, A.sky[1], B.sky[1]); mix(c.skyHor, A.sky[2], B.sky[2]);
    mix(c.fog, A.fog, B.fog); mix(c.ground, A.ground, B.ground); mix(c.grass, A.grass, B.grass); mix(c.bed, A.bed, B.bed);
    mix(c.hemiSky, A.hemi[0], B.hemi[0]); mix(c.hemiGround, A.hemi[1], B.hemi[1]); mix(c.key, A.key[0], B.key[0]);
    mix(c.moon, A.moon[0], B.moon[0]); mix(c.lamp, A.lamp, B.lamp); mix(c.rim, A.rim[0], B.rim[0]);
    const L = MathUtils.lerp;
    this.skyMat.uniforms.top.value.copy(c.skyTop); this.skyMat.uniforms.mid.value.copy(c.skyMid); this.skyMat.uniforms.hor.value.copy(c.skyHor);
    const sun = L(A.sun, B.sun, t);
    this.skyMat.uniforms.sun.value = sun; this.skyMat.uniforms.moonK.value = 1 - sun;
    this.baseFogCol.copy(c.fog);
    this.scene.fog.color.copy(c.fog);
    this.groundMat.color.copy(c.grass).lerp(c.ground, 0.35).multiplyScalar(2.8); this.bedMat.color.copy(c.bed).multiplyScalar(2.6);
    if (WINTER) {
      const snowK = b >= STATIONS.length ? 0.18 : 0.58;
      this.groundMat.color.lerp(this.tmpA.set(0xd8e4f5), snowK);
      this.bedMat.color.lerp(this.tmpA.set(0xcbd6e8), snowK * 0.5);
    }
    this.baseHemi = L(A.hemi[2], B.hemi[2], t);
    this.baseKey = L(A.key[1], B.key[1], t);
    this.baseMoon = L(A.moon[1], B.moon[1], t);
    this.hemi.color.copy(c.hemiSky); this.hemi.groundColor.copy(c.hemiGround); this.hemi.intensity = this.baseHemi;
    this.key.color.copy(c.key); this.key.intensity = this.baseKey;
    this.moon.color.copy(c.moon); this.moon.intensity = this.baseMoon;
    this.haloMat.color.copy(c.lamp); this.poolMat.color.copy(c.lamp);
    if (this.coneMat) this.coneMat.color.copy(c.lamp);
    const night = 1 - sun;
    this.baseHaloOp = 0.85 * night; this.basePoolOp = 0.42 * night; this.baseConeOp = 0.24 * night;
    this.haloMat.opacity = this.baseHaloOp; this.poolMat.opacity = this.basePoolOp;
    if (this.coneMat) this.coneMat.opacity = this.baseConeOp;
    if (this.dustMat) this.dustMat.opacity = this.weather ? (this.weather.dustOpacity ?? 0.7) : (0.14 + 0.26 * night);
    this.starMat.opacity = L(A.stars, B.stars, t);
    this.wireMat.color.copy(c.skyTop).multiplyScalar(0.5);
    RIM.color.copy(c.rim).multiplyScalar(L(A.rim[1], B.rim[1], t));
    PAINT_LIFT.value = 0.2 * night + 0.03;
    // корекція кадру: уночі тіні йдуть у колір туману міста і сильніша віньєтка, вранці — чистіше
    GRADE.lift.value.copy(c.fog).multiplyScalar(0.16 * night + 0.03);
    GRADE.vig.value = 0.16 + 0.14 * night; GRADE.sat.value = 1.08 + 0.06 * night; GRADE.con.value = 0.18 + 0.08 * sun;
    this.baseFogNear = L(A.fogNear, B.fogNear, t);
    this.baseFogFar = L(A.fogFar, B.fogFar, t);
    this.scene.fog.near = this.baseFogNear; this.scene.fog.far = this.baseFogFar;
    if (this.darkK > 0.001) this.applyDarkness();
  }

  /** «Сліпий перегін»: темрява 0..1 — глушимо ліхтарі/небо, зближуємо туман під ліхтар Кирила. */
  setDarkness(k) {
    const clamped = MathUtils.clamp(k, 0, 1);
    if (clamped === this.darkK) return;
    this.darkK = clamped;
    this.applyDarkness();
  }

  applyDarkness() {
    const k = this.darkK;
    const L = MathUtils.lerp;
    this.hemi.intensity = L(this.baseHemi, 0.22, k);
    this.key.intensity = L(this.baseKey, 0.16, k);
    this.moon.intensity = L(this.baseMoon, 0.22, k);
    this.scene.fog.near = L(this.baseFogNear, 12, k);
    this.scene.fog.far = L(this.baseFogFar, 62, k);
    this.scene.fog.color.copy(this.baseFogCol).lerp(this.darkFogCol, k);
    this.haloMat.opacity = L(this.baseHaloOp, 0.14, k);
    this.poolMat.opacity = L(this.basePoolOp, 0.06, k);
    if (this.coneMat) this.coneMat.opacity = L(this.baseConeOp, 0.02, k);
    if (this.scene.environment) this.scene.environmentIntensity = L(0.72, 0.18, k);
  }

  /** Плавный переход к палитре станции idx (по прибытии). */
  goTo(idx, instant = false) {
    if (idx === this.palTo) return;
    this.palFrom = this.palTo; this.palTo = idx; this.palT = instant ? 1 : 0;
    if (instant) this.applyPalette(idx, idx, 1);
  }

  update(dt, z, camera) {
    const snap = (p) => Math.ceil(z / p) * p;
    this.track.position.z = snap(SLEEPER * 20);
    this.catenary.position.z = snap(this.mastPeriod);
    this.wires.position.z = snap(this.mastPeriod);
    this.lampGroup.position.z = snap(this.lampPeriod);
    if (this.dust) this.dust.position.z = snap(40);
    this.ground.position.z = snap(16) - VIEW / 2 + 30;
    this.bed.position.z = snap(2.5) - (VIEW + 60) / 2 + 40;
    this.sky.position.copy(camera.position); this.stars.position.copy(camera.position);
    if (this.snow && this.snow.visible) {
      const sp = this.snowPos, ph = this.snowPhase, cz = camera.position.z;
      const zMin = cz - 75, zMax = cz + 8;
      const speedY = this.weather ? this.weather.snowSpeedY : 2.2;
      const driftX = this.weather ? this.weather.snowDriftX : 0;
      const swirl = this.weather ? this.weather.snowSwirl : 0.9;
      for (let i = 0; i < ph.length; i++) {
        const i3 = i * 3;
        sp[i3] += (driftX + Math.sin(ph[i] + z * 0.08) * swirl) * dt;
        if (sp[i3] < -14) sp[i3] += 28;
        else if (sp[i3] > 14) sp[i3] -= 28;
        sp[i3 + 1] -= dt * (speedY + (ph[i] % 1.4));
        if (sp[i3 + 1] < 0.2) sp[i3 + 1] = 12.0;
        if (sp[i3 + 2] > zMax) sp[i3 + 2] -= 83;
        else if (sp[i3 + 2] < zMin) sp[i3 + 2] += 83;
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
    if (this.dust && this.weather && (this.weather.dustSpeedY || this.weather.dustDriftX)) {
      const dp = this.dustPos, ph = this.dustPhase;
      const dvy = this.weather.dustSpeedY || 0, dvx = this.weather.dustDriftX || 0;
      for (let i = 0; i < ph.length; i++) {
        const i3 = i * 3;
        dp[i3] += (dvx + Math.sin(ph[i] + z * 0.06) * 0.45) * dt;
        if (dp[i3] < -13) dp[i3] += 26;
        else if (dp[i3] > 13) dp[i3] -= 26;
        dp[i3 + 1] += (dvy + Math.cos(ph[i] * 1.3 + z * 0.04) * 0.2) * dt;
        if (dp[i3 + 1] > 7.6) dp[i3 + 1] = 0.4;
        else if (dp[i3 + 1] < 0.3) dp[i3 + 1] = 7.4;
      }
      this.dust.geometry.attributes.position.needsUpdate = true;
    }
    this.key.position.set(11, 15, z + 6); this.key.target.position.set(0, 0, z - 12); this.key.target.updateMatrixWorld();
    this.moon.position.set(-8, 14, z + 8); this.moon.target.position.set(0, 0, z - 10); this.moon.target.updateMatrixWorld();
    // свет города включается заранее (PAL_LEAD до перрона), чтобы город встречал в своей палитре; телепорт — сразу
    const jump = Math.abs(z - this.lastZ) > 60;
    const want = resolveRoutePalette(z, ROUTE, PAL_LEAD, this.biomeLock);
    if (want !== null && want !== this.palTo) this.goTo(want, jump);
    this.updateCorridor(z);
    this.updateLandmarks(-z);
    if (this.palT < 1) {
      this.palT = Math.min(1, this.palT + dt / this.palDur);
      const e = this.palT < 0.5 ? 4 * this.palT ** 3 : 1 - (-2 * this.palT + 2) ** 3 / 2;
      this.applyPalette(this.palFrom, this.palTo, e);
    }
  }

  /** Станция: перроны с навесами, кіоски, таблички, семафор. Строится при подходе, убирается после проезда. */
  station(idx, kit) {
    if (this.stationObj) {
      this.root.remove(this.stationObj);
      this.stationObj.traverse((o) => { if (o.material?.map?.isCanvasTexture && o.material.map !== GLOW) o.material.map.dispose(); });
      for (let i = 0; i < this.stationSlots.length; i += 2) this.stationSlots[i].release(this.stationSlots[i + 1]);
    }
    this.stationObj = null; this.stationIdx = idx; this.stationSlots = [];
    if (idx < 0) return;
    const S = STATIONS[idx];
    const g = new Group(); g.position.z = -S.at;
    const len = 100;
    if (this.props) {
      const ch = { slots: this.stationSlots };
      for (const sx of [-1, 1]) {
        for (let z = -40; z <= 40; z += 20) this.put(ch, 'platform', sx * 6.65, -S.at + z);
        for (let z = -20; z <= 20; z += 20) this.put(ch, 'canopy', sx * 6.65, -S.at + z);
        this.put(ch, 'kiosk', sx * 10.2, -S.at + (sx > 0 ? 12 : -16), { y: 0.7 });
      }
      if (idx === 0) { this.put(ch, 'water_tower', 26, -S.at - 70); this.put(ch, 'depot', 40, -S.at - 150); }
      else this.put(ch, 'footbridge', 0, -S.at - 52);
    } else {
      // запасной вариант, пока common.glb не догрузился
      const platMat = new MeshStandardMaterial({ color: 0x3a3f4c, roughness: 0.88 });
      for (const sx of [-1, 1]) { const p = new Mesh(new BoxGeometry(5.2, 1.0, len), platMat); p.position.set(sx * 9.25, 0.2, 0); g.add(p); }
    }
    // одна табличка на обидва боки: 1024×256 з текстом — ~50 мс на телефоні, а станція будується й посеред забігу
    const signMat = new MeshBasicMaterial({ map: signTexture(S.name, idx === 0 ? 'Харківська обл.' : idx === STATIONS.length - 1 ? 'кінцева' : ''), toneMapped: false, fog: true });
    for (const sx of [-1, 1]) {
      const x = sx * (LANE * 1.5 + 4.3);
      for (const z of [-30, 30]) {
        const sign = new Mesh(new PlaneGeometry(5.2, 1.3), signMat);
        sign.position.set(x - sx * 0.4, 4.0, z); sign.rotation.y = sx > 0 ? -Math.PI / 2 + 0.25 : Math.PI / 2 - 0.25; g.add(sign);
      }
    }
    const mast = kit.mesh('signal_mast'); mast.position.set(LANE * 1.5 + 1.3, 0, 58); g.add(mast);
    this.root.add(g);
    this.stationObj = g;
  }
}
