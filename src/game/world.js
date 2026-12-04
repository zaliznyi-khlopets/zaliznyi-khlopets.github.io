// Мир раннера: небо, туман, свет, колеи, опоры контактной сети, фонари, станции и перекраска сцены по станциям.
// Всё повторяющееся — инстансы, которые «перескакивают» за игроком (период кратен шагу шпал), без создания объектов в цикле.
import {
  Group, Mesh, InstancedMesh, BoxGeometry, PlaneGeometry, SphereGeometry, BufferGeometry, Float32BufferAttribute,
  MeshStandardMaterial, MeshLambertMaterial, MeshBasicMaterial, ShaderMaterial, PointsMaterial, Points, Color, Fog,
  HemisphereLight, DirectionalLight, CanvasTexture, SRGBColorSpace, RepeatWrapping, AdditiveBlending, BackSide, Matrix4, MathUtils, Sprite, SpriteMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINT_LIFT } from './kit.js';
import { ROUTE, FINISH_AT } from './route.js';

export const LANE = 3.3;            // шаг колей, м
export const LANES = [-LANE, 0, LANE];
const SLEEPER = 0.625;              // шаг шпал; все периоды кратны ему
const VIEW = 230;                   // длина «живого» участка трассы впереди

// Станции: дорога сквозь ночь к утру. at — дистанция (м), где станция стоит; цвета — для её перегона.
// світло кожної станції маршруту (порядок — як у ROUTE)
const PALETTES = [
  { sky: ['#03060F', '#0A1430', '#22356A'], fog: '#111C3D', ground: '#1C2540', bed: '#4A4440',
    hemi: ['#8EA4E6', '#3A2A1E', 1.55], key: ['#FFB46A', 1.7], moon: ['#BFD0FF', 1.1], lamp: '#FFB861', stars: 1, sun: 0 },
  { sky: ['#020B12', '#06222C', '#14505C'], fog: '#0E2F3A', ground: '#182A30', bed: '#43494A',
    hemi: ['#86D0E2', '#1E2C28', 1.55], key: ['#BFE6FF', 1.5], moon: ['#CFF3FF', 1.15], lamp: '#D6EEFF', stars: 0.8, sun: 0 },
  { sky: ['#0C1434', '#33305A', '#C56B3E'], fog: '#3E2E3A', ground: '#1E1A24', bed: '#433A34',
    hemi: ['#B3A6DE', '#4A3020', 1.6], key: ['#FFB27A', 1.7], moon: ['#FFD0A8', 0.8], lamp: '#FFC27A', stars: 0.35, sun: 0.35 },
  { sky: ['#3A6CB0', '#86A9D6', '#FFC870'], fog: '#E7B07A', ground: '#3A3328', bed: '#4A4034',
    hemi: ['#CFE2FF', '#6A4A2A', 1.6], key: ['#FFE2A8', 2.0], moon: ['#FFF1D0', 1.2], lamp: '#FFE0A0', stars: 0, sun: 1 },
];
export const STATIONS = ROUTE.map((r, i) => ({ ...r, ...PALETTES[i] }));
export { FINISH_AT };

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.22, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
export const GLOW = glowTexture();

function gravelTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, 128, 128);
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // щебінь: камінці різного розміру, тепліші й холодніші, з темними щілинами між ними
  for (let i = 0; i < 700; i++) {
    const v = 95 + rnd() * 105 | 0, w = rnd() < 0.5 ? 8 : -5;
    const x = rnd() * 128, y = rnd() * 128, r = 1.2 + rnd() * 2.8;
    g.fillStyle = 'rgba(20,20,26,.55)'; g.beginPath(); g.ellipse(x + 0.8, y + 0.9, r, r * 0.75, 0, 0, 7); g.fill();
    g.fillStyle = `rgb(${v + w},${v},${v - w})`; g.beginPath(); g.ellipse(x, y, r, r * 0.75, rnd() * 3, 0, 7); g.fill();
  }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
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

export class World {
  constructor(scene, park, { reduced = false } = {}) {
    this.scene = scene; this.park = park; this.reduced = reduced;
    this.root = new Group(); scene.add(this.root);
    this.pal = 0; this.palFrom = 0; this.palTo = 0; this.palT = 1;
    this.colors = {
      skyTop: new Color(), skyMid: new Color(), skyHor: new Color(), fog: new Color(), ground: new Color(), bed: new Color(),
      hemiSky: new Color(), hemiGround: new Color(), key: new Color(), moon: new Color(), lamp: new Color(),
    };
    this.buildLights(); this.buildSky(); this.buildGround(); this.buildTrack(); this.buildCatenary(); this.buildLamps(); this.buildTown();
    this.stationObj = null; this.stationIdx = -1;
    this.applyPalette(0, 0, 1);
  }

  buildLights() {
    this.hemi = new HemisphereLight(0xffffff, 0x222222, 1); this.scene.add(this.hemi);
    this.key = new DirectionalLight(0xffffff, 1); this.key.position.set(9, 7, -6); this.scene.add(this.key); this.scene.add(this.key.target);
    this.moon = new DirectionalLight(0xffffff, 1); this.moon.position.set(-8, 14, 8); this.scene.add(this.moon); this.scene.add(this.moon.target);
    this.scene.fog = new Fog(0x000000, 30, 150);
  }

  buildSky() {
    this.skyMat = new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new Color() }, mid: { value: new Color() }, hor: { value: new Color() }, sun: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform float sun; varying vec3 vP;
        void main(){ float h = vP.y; vec3 c = h < 0.12 ? mix(hor, mid, smoothstep(-0.05, 0.12, h)) : mix(mid, top, smoothstep(0.12, 0.6, h));
          float glow = pow(max(0.0, 1.0 - length(vec2(vP.x * 0.9, (vP.y - 0.02) * 2.2) - vec2(0.0, 0.0)) ), 6.0) * sun;
          c += vec3(1.0, 0.78, 0.45) * glow * step(vP.z, 0.0);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.sky = new Mesh(new SphereGeometry(420, 24, 12), this.skyMat); this.sky.renderOrder = -2; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    // звёзды: только верхняя полусфера, гаснут к утру
    const pts = []; let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 420; i++) {
      const th = rnd() * Math.PI * 2, ph = Math.acos(0.08 + rnd() * 0.92);
      pts.push(Math.sin(ph) * Math.cos(th) * 400, Math.cos(ph) * 400, Math.sin(ph) * Math.sin(th) * 400);
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.starMat = new PointsMaterial({ color: 0xdfe6ff, size: 2.2, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false });
    this.stars = new Points(g, this.starMat); this.stars.frustumCulled = false; this.scene.add(this.stars);
  }

  buildGround() {
    this.groundMat = new MeshLambertMaterial({ color: 0x111111 });
    this.ground = new Mesh(new PlaneGeometry(400, VIEW + 120), this.groundMat);
    this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.32; this.root.add(this.ground);
    const tex = gravelTexture(); tex.repeat.set(6, (VIEW + 60) / 2.5);
    this.bedMat = new MeshLambertMaterial({ map: tex, color: 0x777777 });
    this.bed = new Mesh(new PlaneGeometry(LANE * 3 + 3.2, VIEW + 60), this.bedMat);
    this.bed.rotation.x = -Math.PI / 2; this.bed.position.y = -0.24; this.root.add(this.bed);
    // насыпь: скосы по краям
    const slope = new Mesh(new PlaneGeometry(2.4, VIEW + 60), this.bedMat);
    for (const sx of [-1, 1]) {
      // дочерний к ложу: локальная z — вверх, поворот вокруг оси вдоль колеи
      const m = slope.clone(); m.position.set(sx * ((LANE * 3 + 3.2) / 2 + 1.15), 0, -0.38); m.rotation.set(0, sx * 0.32, 0); this.bed.add(m);
    }
  }

  buildTrack() {
    const n = Math.ceil((VIEW + 60) / SLEEPER);
    const sleeperMat = new MeshLambertMaterial({ color: 0xffffff });
    this.sleepers = new InstancedMesh(new BoxGeometry(2.5, 0.14, 0.24), sleeperMat, n * 3);
    const m = new Matrix4(), col = new Color();
    // шпали не однакові: дерево старе й нове, бетонні — сірі. Візерунок з періодом 20 шпал = крок «перескоку» колії, тож стрибка не видно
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
    this.rails = new Mesh(mergeGeometries(rails), new MeshStandardMaterial({ color: 0xaab0bb, metalness: 0.7, roughness: 0.3 }));
    this.rails.frustumCulled = false;
    this.track = new Group(); this.track.add(this.sleepers, this.rails); this.root.add(this.track);
  }

  buildCatenary() {
    this.mastPeriod = SLEEPER * 64; // 40 м
    const per = Math.ceil((VIEW + 80) / this.mastPeriod) + 1;
    this.masts = this.park.instanced('catenary_mast', per * 2);
    this.catenary = new Group(); this.catenary.add(this.masts.object);
    for (let i = 0; i < per; i++) for (const sx of [-1, 1]) {
      const id = this.masts.take();
      this.masts.set(id, sx * (LANE * 1.5 + 2.4), 0, 40 - i * this.mastPeriod, sx > 0 ? Math.PI : 0, 1);
    }
    // провода: контактный и несущий над каждой колеёй (длинные тонкие брусья)
    const wires = [];
    for (const x of LANES) {
      const a = new BoxGeometry(0.03, 0.03, VIEW + 80); a.translate(x, 6.0, -(VIEW + 80) / 2 + 40); wires.push(a);
      const b = new BoxGeometry(0.025, 0.025, VIEW + 80); b.translate(x, 6.85, -(VIEW + 80) / 2 + 40); wires.push(b);
    }
    this.wires = new Mesh(mergeGeometries(wires), new MeshBasicMaterial({ color: 0x1b2a57 }));
    this.wires.frustumCulled = false;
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
    // световые пятна под фонарями
    this.poolMat = new MeshBasicMaterial({ map: GLOW, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.28 });
    // пляма від ліхтаря заходить на крайню колію — колію видно, а не чорну смугу
    const pool = new PlaneGeometry(15, 15); pool.rotateX(-Math.PI / 2);
    for (let i = 0; i < pos.length; i += 3) { const p = new Mesh(pool, this.poolMat); p.position.set(pos[i] * 0.62, -0.2, pos[i + 2]); this.lampGroup.add(p); }
    this.root.add(this.lampGroup);
  }

  buildTown() {
    // дальний план: склады, депо, дома с окнами; период 120 м
    this.townPeriod = SLEEPER * 192;
    const boxes = [], wins = [];
    let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let rep = 0; rep < 3; rep++) for (let i = 0; i < 14; i++) {
      const sx = i % 2 ? 1 : -1;
      const w = 8 + rnd() * 16, h = 5 + rnd() * (rnd() > 0.8 ? 20 : 8), d = 6 + rnd() * 12;
      const x = sx * (34 + rnd() * 50), z = 40 - rep * this.townPeriod - rnd() * this.townPeriod;
      const b = new BoxGeometry(w, h, d); b.translate(x, h / 2 - 0.3, z); boxes.push(b);
      const rows = Math.floor(h / 3), cols = Math.floor(w / 2.5);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (rnd() > 0.32) continue;
        wins.push(x - sx * (w / 2 + 0.05) * 0 + (c - cols / 2 + 0.5) * 2.5, 1.6 + r * 3, z + d / 2 + 0.05);
      }
    }
    this.townMat = new MeshLambertMaterial({ color: 0x0b1020 });
    this.town = new Mesh(mergeGeometries(boxes), this.townMat); this.town.frustumCulled = false;
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(wins, 3));
    this.winMat = new PointsMaterial({ color: 0xffc77a, size: 1.1, transparent: true, depthWrite: false, opacity: 0.9 });
    const w = new Points(g, this.winMat); w.frustumCulled = false;
    this.townGroup = new Group(); this.townGroup.add(this.town, w); this.root.add(this.townGroup);
  }

  /** Перекраска: из палитры a в b, t — 0..1 */
  applyPalette(a, b, t) {
    const A = STATIONS[a], B = STATIONS[b], c = this.colors;
    const mix = (out, x, y) => out.set(x).lerp(new Color(y), t);
    mix(c.skyTop, A.sky[0], B.sky[0]); mix(c.skyMid, A.sky[1], B.sky[1]); mix(c.skyHor, A.sky[2], B.sky[2]);
    mix(c.fog, A.fog, B.fog); mix(c.ground, A.ground, B.ground); mix(c.bed, A.bed, B.bed);
    mix(c.hemiSky, A.hemi[0], B.hemi[0]); mix(c.hemiGround, A.hemi[1], B.hemi[1]); mix(c.key, A.key[0], B.key[0]);
    mix(c.moon, A.moon[0], B.moon[0]); mix(c.lamp, A.lamp, B.lamp);
    const L = MathUtils.lerp;
    this.skyMat.uniforms.top.value.copy(c.skyTop); this.skyMat.uniforms.mid.value.copy(c.skyMid); this.skyMat.uniforms.hor.value.copy(c.skyHor);
    this.skyMat.uniforms.sun.value = L(A.sun, B.sun, t);
    this.scene.fog.color.copy(c.fog);
    this.groundMat.color.copy(c.ground); this.bedMat.color.copy(c.bed).multiplyScalar(2.6);
    this.hemi.color.copy(c.hemiSky); this.hemi.groundColor.copy(c.hemiGround); this.hemi.intensity = L(A.hemi[2], B.hemi[2], t);
    this.key.color.copy(c.key); this.key.intensity = L(A.key[1], B.key[1], t);
    this.moon.color.copy(c.moon); this.moon.intensity = L(A.moon[1], B.moon[1], t);
    this.haloMat.color.copy(c.lamp); this.poolMat.color.copy(c.lamp);
    const night = 1 - L(A.sun, B.sun, t);
    this.haloMat.opacity = 0.85 * night; this.poolMat.opacity = 0.42 * night; this.winMat.opacity = 0.9 * night;
    this.starMat.opacity = L(A.stars, B.stars, t);
    this.townMat.color.copy(c.fog).multiplyScalar(0.8);
    PAINT_LIFT.value = L(0.2, 0.2, t) * night + 0.03;
    this.scene.fog.near = L(28, 40, t * (b === 3 ? 1 : 0)); this.scene.fog.far = 150;
  }

  /** Плавный переход к палитре станции idx (по прибытии). */
  goTo(idx, instant = false) {
    if (idx === this.palTo) return;
    this.palFrom = this.palTo; this.palTo = idx; this.palT = instant ? 1 : 0;
    if (instant) this.applyPalette(idx, idx, 1);
  }

  update(dt, z, camera) {
    // всё периодическое — к ближайшему кратному периода позади игрока
    const snap = (p) => Math.ceil(z / p) * p;
    this.track.position.z = snap(SLEEPER * 20);
    this.catenary.position.z = snap(this.mastPeriod);
    this.wires.position.z = snap(SLEEPER * 4);
    this.lampGroup.position.z = snap(this.lampPeriod);
    this.townGroup.position.z = snap(this.townPeriod);
    this.ground.position.z = z - VIEW / 2 + 30;
    this.bed.position.z = snap(2.5) - (VIEW + 60) / 2 + 40;
    this.sky.position.copy(camera.position); this.stars.position.copy(camera.position);
    this.key.position.set(9, 7, z - 6); this.key.target.position.set(0, 0, z - 20);
    this.moon.position.set(-8, 14, z + 8); this.moon.target.position.set(0, 0, z - 10);
    if (this.palT < 1) {
      this.palT = Math.min(1, this.palT + dt / 4);
      const e = this.palT < 0.5 ? 4 * this.palT ** 3 : 1 - (-2 * this.palT + 2) ** 3 / 2;
      this.applyPalette(this.palFrom, this.palTo, e);
    }
  }

  /** Станционная платформа с табличками: строится при подходе, убирается после проезда. */
  station(idx, kit) {
    if (this.stationObj) { this.root.remove(this.stationObj); this.stationObj.traverse((o) => { if (o.material?.map?.isCanvasTexture && o.material.map !== GLOW) o.material.map.dispose(); }); }
    this.stationObj = null; this.stationIdx = idx;
    if (idx < 0) return;
    const S = STATIONS[idx];
    const g = new Group(); g.position.z = -S.at;
    const platMat = new MeshLambertMaterial({ color: 0x3a3f4c });
    const edgeMat = new MeshBasicMaterial({ color: 0xffd23f });
    const len = 90;
    for (const sx of [-1, 1]) {
      const x = sx * (LANE * 1.5 + 4.3);
      const p = new Mesh(new BoxGeometry(5.2, 1.0, len), platMat); p.position.set(x, 0.2, 0); g.add(p);
      const e = new Mesh(new BoxGeometry(0.25, 0.02, len), edgeMat); e.position.set(x - sx * 2.35, 0.71, 0); g.add(e);
      const tex = signTexture(S.name, idx === 0 ? 'Харківська обл.' : idx === STATIONS.length - 1 ? 'кінцева' : '');
      const signMat = new MeshBasicMaterial({ map: tex, toneMapped: false, fog: true });
      for (const z of [-28, 0, 28]) {
        const sign = new Mesh(new PlaneGeometry(5.2, 1.3), signMat);
        sign.position.set(x - sx * 0.4, 4.0, z); sign.rotation.y = sx > 0 ? -Math.PI / 2 + 0.25 : Math.PI / 2 - 0.25; g.add(sign);
        for (const d of [-2.2, 2.2]) { const post = new Mesh(new BoxGeometry(0.1, 3.4, 0.1), platMat); post.position.set(x - sx * 0.4, 2.3, z + d * 0.96); g.add(post); }
      }
      // навес
      const roof = new Mesh(new BoxGeometry(5.6, 0.25, len * 0.6), new MeshLambertMaterial({ color: 0x1b2340 })); roof.position.set(x, 5.6, 0); g.add(roof);
    }
    // большой семафор у въезда: зелёный
    const mast = kit.mesh('signal_mast'); mast.position.set(LANE * 1.5 + 1.3, 0, 52); mast.rotation.y = 0; g.add(mast);
    this.root.add(g);
    this.stationObj = g;
  }
}
