// Ночной перрон «Лозова» на Three.js. Грузится лениво после первой отрисовки.
// Бюджет: Intel HD 520 — без теней и постобработки; свечения — аддитивные спрайты, пятна света — декали.
// Сцена показывается (data-ready) только вместе с GLB-Кириллом: постер на главной — кадр этой же сцены (scripts/poster.mjs),
// подмена без «скелетов». Капсульный силуэт — запасной, если GLB не загрузился.
import {
  WebGLRenderer, Scene, PerspectiveCamera, FogExp2, Color, Group, Mesh, InstancedMesh, Object3D,
  BoxGeometry, PlaneGeometry, CylinderGeometry, CapsuleGeometry, SphereGeometry, ConeGeometry,
  MeshStandardMaterial, MeshBasicMaterial, SpriteMaterial, Sprite, CanvasTexture, AdditiveBlending,
  HemisphereLight, DirectionalLight, PointLight, BufferGeometry, Float32BufferAttribute, Points, PointsMaterial,
  LineSegments, LineBasicMaterial, ACESFilmicToneMapping, SRGBColorSpace, MathUtils, Vector3, DoubleSide, ShaderMaterial, UniformsLib,
} from 'three';
import { WINTER } from '../season.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const STOP_Z = -9.5; // где останавливается кабина
const START_Z = -125;
const ARRIVE_MS = 6500;

function glowTexture(inner = 'rgba(255,214,150,1)', outer = 'rgba(255,159,67,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, inner); r.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.45)')); r.addColorStop(1, outer);
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

function signTexture(text, sub) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#16307a'; g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = '#eef1fa'; g.lineWidth = 10; g.strokeRect(14, 14, 996, 228);
  g.fillStyle = '#eef1fa'; g.textAlign = 'center';
  g.font = "800 128px 'Fixel Display', Arial, sans-serif"; g.fillText(text, 512, 150);
  g.font = "600 40px 'Fixel Text', Arial, sans-serif"; g.fillText(sub, 512, 212);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}

function windowsTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#0b1230'; g.fillRect(0, 0, 512, 64);
  for (let x = 8; x < 512; x += 64) {
    const lit = Math.random() > 0.15;
    const gr = g.createLinearGradient(0, 8, 0, 56);
    gr.addColorStop(0, lit ? '#ffe6b8' : '#2a3354'); gr.addColorStop(1, lit ? '#ffb45e' : '#151c38');
    g.fillStyle = gr; g.beginPath(); g.roundRect(x, 10, 48, 44, 8); g.fill();
  }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

// Силуэт с контровым светом: фигура почти не освещена, тёплая кромка только по краю со стороны фонаря
function rimMaterial(color, rim = 0xffb46a, power = 3.0, strength = 1.6) {
  return new ShaderMaterial({
    fog: true,
    uniforms: { ...UniformsLib.fog, uBase: { value: new Color(color) }, uRim: { value: new Color(rim) }, uPow: { value: power }, uK: { value: strength } },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vN; varying vec3 vV;
      void main() {
        vN = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vV = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec3 uBase; uniform vec3 uRim; uniform float uPow; uniform float uK;
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec3 n = normalize(vN);
        float fr = pow(1.0 - max(dot(n, normalize(vV)), 0.0), uPow);
        float side = smoothstep(-0.1, 0.8, -n.x * 0.75 + n.y * 0.5);
        gl_FragColor = vec4(uBase + uRim * fr * side * uK, 1.0);
        #include <fog_fragment>
      }`,
  });
}

function buildHero() {
  // Силуэт: крупный парень 190 см, руки чуть в стороны. Тёмный, с тёплым контровым светом и жёлтой футболкой в тени.
  const g = new Group();
  const skin = rimMaterial(0x070a16);
  const shirt = rimMaterial(0x2b2308, 0xffc75e, 2.6, 2.0);
  const shorts = rimMaterial(0x04060c, 0xffb46a, 3.2, 1.2);
  const torso = new Mesh(new CapsuleGeometry(0.42, 0.55, 6, 14), shirt);
  torso.scale.set(1.25, 1, 0.95); torso.position.y = 1.28;
  const belly = new Mesh(new SphereGeometry(0.46, 16, 12), shirt);
  belly.scale.set(1.08, 0.92, 0.95); belly.position.set(0, 1.08, 0.08);
  const hips = new Mesh(new CapsuleGeometry(0.4, 0.15, 6, 12), shorts); hips.scale.set(1.25, 1, 0.9); hips.position.y = 0.78;
  const legGeo = new CapsuleGeometry(0.17, 0.62, 4, 10);
  const lLeg = new Mesh(legGeo, skin); lLeg.position.set(-0.23, 0.38, 0);
  const rLeg = lLeg.clone(); rLeg.position.x = 0.23;
  const armGeo = new CapsuleGeometry(0.11, 0.6, 4, 10);
  const lArm = new Mesh(armGeo, skin); lArm.position.set(-0.62, 1.2, 0.02); lArm.rotation.z = 0.12;
  const rArm = lArm.clone(); rArm.position.x = 0.62; rArm.rotation.z = -0.12;
  const sleeveGeo = new CapsuleGeometry(0.15, 0.1, 4, 10);
  const lSl = new Mesh(sleeveGeo, shirt); lSl.position.set(-0.56, 1.56, 0); lSl.rotation.z = 0.35;
  const rSl = lSl.clone(); rSl.position.x = 0.56; rSl.rotation.z = -0.35;
  const neck = new Mesh(new CylinderGeometry(0.15, 0.18, 0.2, 10), skin); neck.position.y = 1.86;
  const head = new Mesh(new SphereGeometry(0.2, 18, 14), skin); head.scale.set(1, 1.15, 1.08); head.position.y = 2.08;
  const hair = new Mesh(new SphereGeometry(0.205, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), rimMaterial(0x1c1808, 0xffe3a8, 2.2, 2.2));
  hair.scale.copy(head.scale); hair.position.copy(head.position).add(new Vector3(0, 0.02, -0.01));
  g.add(torso, belly, hips, lLeg, rLeg, lArm, rArm, lSl, rSl, neck, head, hair);
  // тень-подложка
  const shadow = new Mesh(new PlaneGeometry(1.8, 1.1), new MeshBasicMaterial({ map: glowTexture('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.01;
  g.add(shadow);
  g.userData.breathe = torso;
  return g;
}

// «Тарпан» (ЕКр1) — та сама модель, що в грі (tools/forma/trains.mjs → models/trains/tarpan.glb, ~45 КБ, вантажиться разом із 3D).
// Голова — в z = 0, ніс у +Z; фари — у моделі, тут лише ореоли, промені й світло на перон.
async function buildTarpan(glowTex) {
  const [{ loadKit }, { buildConsist }] = await Promise.all([import('../game/kit.js'), import('../game/consists.js')]);
  const kit = await loadKit('/models/trains/tarpan.glb');
  const train = new Group();
  const c = buildConsist(kit, ['tarpan_head', 'tarpan_car', 'tarpan_car']);
  c.object.position.z = 0.1; train.add(c.object);
  const heads = new Group();
  for (const x of [-0.62, 0.62]) {
    const flare = new Sprite(new SpriteMaterial({ map: glowTex, color: 0xfff1cc, blending: AdditiveBlending, depthWrite: false, transparent: true }));
    flare.scale.setScalar(2.6); flare.position.set(x, 1.86, -0.3); heads.add(flare);
  }
  const beamGeo = new ConeGeometry(2.6, 26, 24, 1, true); beamGeo.translate(0, -13, 0); beamGeo.rotateX(-Math.PI / 2);
  const beam = new Mesh(beamGeo, new MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.07, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
  beam.position.set(0, 1.86, 0.2); beam.rotation.x = 0.04; heads.add(beam);
  train.add(heads);
  const headLight = new PointLight(0xffe2a8, 0, 22, 1.6); headLight.position.set(0, 2.2, 4); train.add(headLight);
  train.userData = { heads, beam, light: headLight };
  return train;
}

function buildTrain(glowTex) {
  // Запасний поїзд, якщо tarpan.glb не завантажився: нічний синій, жовта смуга — кольори Кирила.
  const train = new Group();
  const body = new MeshStandardMaterial({ color: 0x2d4596, roughness: 0.4, metalness: 0.3, emissive: 0x0a1440 });
  const stripe = new MeshStandardMaterial({ color: 0xffd23f, emissive: 0x8a6a00, roughness: 0.5 });
  const dark = new MeshStandardMaterial({ color: 0x070a14, roughness: 0.6 });
  const winTex = windowsTexture();
  const win = new MeshBasicMaterial({ map: winTex, toneMapped: false });
  const CAR = 22, W = 3.1, H = 3.5;
  for (let i = 0; i < 3; i++) {
    const car = new Group();
    const box = new Mesh(new BoxGeometry(W, H, CAR), body); box.position.y = H / 2 + 0.9;
    const st = new Mesh(new BoxGeometry(W + 0.02, 0.22, CAR), stripe); st.position.y = 1.75;
    const roof = new Mesh(new BoxGeometry(W - 0.4, 0.35, CAR - 1), dark); roof.position.y = H + 1.05;
    const skirt = new Mesh(new BoxGeometry(W - 0.3, 0.8, CAR - 2), dark); skirt.position.y = 0.55;
    const winGeo = new PlaneGeometry(CAR - 2.5, 1.0);
    const wl = new Mesh(winGeo, win); wl.position.set(-W / 2 - 0.01, 3.05, 0); wl.rotation.y = -Math.PI / 2;
    const wr = wl.clone(); wr.position.x = W / 2 + 0.01; wr.rotation.y = Math.PI / 2;
    car.add(box, st, roof, skirt, wl, wr);
    car.position.z = -(i * (CAR + 0.6)) - CAR / 2;
    train.add(car);
  }
  // Кабина: скошенный нос
  const nose = new Mesh(new BoxGeometry(W, H * 0.62, 2.2), body); nose.position.set(0, 1.95, 1.0);
  const cap = new Mesh(new BoxGeometry(W, H * 0.42, 1.4), body); cap.position.set(0, 3.95, 0.2); cap.rotation.x = -0.55;
  const windshield = new Mesh(new PlaneGeometry(W - 0.5, 1.15), new MeshBasicMaterial({ color: 0x0a1a3a }));
  windshield.position.set(0, 3.9, 0.82); windshield.rotation.x = -0.55;
  const noseStripe = new Mesh(new BoxGeometry(W + 0.02, 0.22, 2.22), stripe); noseStripe.position.set(0, 1.75, 1.0);
  train.add(nose, cap, windshield, noseStripe);
  // Фары + лучи в тумане
  const heads = new Group();
  for (const x of [-0.95, 0.95]) {
    const lamp = new Mesh(new SphereGeometry(0.16, 12, 8), new MeshBasicMaterial({ color: 0xfff6dd, toneMapped: false, fog: false }));
    lamp.position.set(x, 1.35, 2.12);
    const flare = new Sprite(new SpriteMaterial({ map: glowTex, color: 0xfff1cc, blending: AdditiveBlending, depthWrite: false, transparent: true }));
    flare.scale.setScalar(3.2); flare.position.copy(lamp.position).add(new Vector3(0, 0, 0.2));
    heads.add(lamp, flare);
  }
  const beamGeo = new ConeGeometry(2.6, 26, 24, 1, true); beamGeo.translate(0, -13, 0); beamGeo.rotateX(-Math.PI / 2);
  const beam = new Mesh(beamGeo, new MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.07, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
  beam.position.set(0, 1.35, 2.2); beam.rotation.x = 0.04;
  heads.add(beam);
  train.add(heads);
  train.userData.heads = heads; train.userData.beam = beam;
  const headLight = new PointLight(0xffe2a8, 0, 22, 1.6); headLight.position.set(0, 1.8, 4);
  train.add(headLight); train.userData.light = headLight;
  return train;
}

// Отдаём поток браузеру между этапами сборки: нет длинных задач (TBT)
const breathe = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 120 }) : setTimeout(r, 16)));

// ?poster — кадр для постера: время стоит на первом кадре прибытия (scripts/poster.mjs)
const posterShot = new URLSearchParams(location.search).has('poster');

export async function mountPlatform(host, kg = 190) {
  // GLB Кирилла качается параллельно со сборкой перрона; без него сцену не показываем
  const kirill = import('./kirill.js').then((m) => m.loadKirill('/models/kirill.glb', kg)).catch(() => null);
  const renderer = new WebGLRenderer({ antialias: devicePixelRatio < 2, powerPreference: 'high-performance', alpha: false });
  let dpr = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(0x050914);
  host.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.fog = new FogExp2(0x0b1536, 0.03);
  scene.background = new Color(0x060c22);
  const camera = new PerspectiveCamera(50, 1, 0.1, 400);

  // Свет: холодное небо + тёплый натрий
  scene.add(new HemisphereLight(0x3a4f9a, 0x0a0c14, 0.55));
  const moon = new DirectionalLight(0x8ea2ff, 0.35); moon.position.set(-6, 10, 4); scene.add(moon);
  const warm = new PointLight(0xffa04a, 22, 16, 1.7); warm.position.set(-1.6, 5.2, -5.5); scene.add(warm);
  const warm2 = new PointLight(0xffa04a, 14, 16, 1.7); warm2.position.set(-1.6, 5.2, 4); scene.add(warm2);

  await breathe();
  const glowTex = glowTexture();
  const floorGlow = glowTexture('rgba(255,170,90,0.55)', 'rgba(255,159,67,0)');

  // Перрон
  const platMat = new MeshStandardMaterial({ color: WINTER ? 0x24305a : 0x1a2246, roughness: 0.7, metalness: 0.1 });
  const plat = new Mesh(new BoxGeometry(7, 1.2, 160), platMat); plat.position.set(-1.4, -0.6, -60); scene.add(plat);
  const tiles = new LineSegments(platformLines(), new LineBasicMaterial({ color: 0x232d58, transparent: true, opacity: 0.55 }));
  scene.add(tiles);
  // Жёлтая тактильная полоса у края
  const strip = new InstancedMesh(new BoxGeometry(0.32, 0.02, 0.9), new MeshBasicMaterial({ color: 0xd9b232 }), 110);
  const o = new Object3D();
  for (let i = 0; i < 110; i++) { o.position.set(1.75, 0.011, 8 - i * 1.4); o.updateMatrix(); strip.setMatrixAt(i, o.matrix); }
  scene.add(strip);
  // Колея (1520 мм) и шпалы
  const ground = new Mesh(new PlaneGeometry(40, 200), new MeshStandardMaterial({ color: 0x0a0f22, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(6, -1.2, -60); scene.add(ground);
  const railMat = new MeshStandardMaterial({ color: 0x8c96b8, metalness: 0.9, roughness: 0.25 });
  for (const x of [3.35, 4.87]) { const r = new Mesh(new BoxGeometry(0.08, 0.16, 200), railMat); r.position.set(x, -1.02, -60); scene.add(r); }
  const sleepers = new InstancedMesh(new BoxGeometry(2.7, 0.12, 0.26), new MeshStandardMaterial({ color: 0x141a30, roughness: 1 }), 300);
  for (let i = 0; i < 300; i++) { o.position.set(4.11, -1.12, 20 - i * 0.62); o.updateMatrix(); sleepers.setMatrixAt(i, o.matrix); }
  scene.add(sleepers);

  await breathe();
  // Фонари вдоль перрона: столбы, головы, ореолы, пятна на плитке
  const postGeo = new CylinderGeometry(0.06, 0.09, 5.4, 8);
  const postMat = new MeshStandardMaterial({ color: 0x232c4f, roughness: 0.6, metalness: 0.5 });
  const headGeo = new BoxGeometry(0.9, 0.12, 0.34);
  const headMat = new MeshBasicMaterial({ color: 0xffe4b8, toneMapped: false });
  const halos = [];
  for (let i = 0; i < 9; i++) {
    const z = 4 - i * 9.5;
    const post = new Mesh(postGeo, postMat); post.position.set(-2.4, 2.7, z); scene.add(post);
    const arm = new Mesh(new BoxGeometry(1.1, 0.06, 0.06), postMat); arm.position.set(-1.9, 5.35, z); scene.add(arm);
    const head = new Mesh(headGeo, headMat); head.position.set(-1.45, 5.3, z); scene.add(head);
    const halo = new Sprite(new SpriteMaterial({ map: glowTex, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
    halo.scale.setScalar(4.2); halo.position.set(-1.45, 5.2, z); scene.add(halo); halos.push(halo);
    const pool = new Mesh(new PlaneGeometry(6.5, 6.5), new MeshBasicMaterial({ map: floorGlow, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(-1.1, 0.02, z); scene.add(pool);
  }
  // Контактная сеть: опоры по ту сторону пути и провода
  const wires = [];
  for (let i = 0; i < 8; i++) {
    const z = 10 - i * 22;
    const mast = new Mesh(new BoxGeometry(0.2, 7.5, 0.2), postMat); mast.position.set(7.2, 2.6, z); scene.add(mast);
    const bar = new Mesh(new BoxGeometry(3.4, 0.08, 0.08), postMat); bar.position.set(5.6, 5.9, z); scene.add(bar);
  }
  wires.push(3.3, 5.75, 20, 3.3, 5.75, -160, 4.9, 5.75, 20, 4.9, 5.75, -160, 4.1, 6.3, 20, 4.1, 6.3, -160);
  const wg = new BufferGeometry(); wg.setAttribute('position', new Float32BufferAttribute(wires, 3));
  scene.add(new LineSegments(wg, new LineBasicMaterial({ color: 0x3a4677 })));

  // Табличка станции
  const sign = new Mesh(new PlaneGeometry(3.2, 0.8), new MeshBasicMaterial({ map: signTexture('ЛОЗОВА', 'наступна станція — нове життя'), toneMapped: false }));
  sign.material.color = new Color(0.78, 0.78, 0.82);
  sign.position.set(-2.0, 3.6, -14.5); sign.rotation.y = 0.5; scene.add(sign);
  for (const dx of [-1.2, 1.2]) { const leg = new Mesh(new BoxGeometry(0.05, 3.6, 0.05), postMat); leg.position.set(-2.0 + dx * Math.cos(0.5), 1.8, -14.5 - dx * Math.sin(0.5)); scene.add(leg); }

  // Семафор вдали
  const sem = new Mesh(new BoxGeometry(0.4, 1.0, 0.25), postMat); sem.position.set(6.4, 4.2, -48); scene.add(sem);
  const semPole = new Mesh(new BoxGeometry(0.12, 4.2, 0.12), postMat); semPole.position.set(6.4, 1.6, -48); scene.add(semPole);
  const green = new Sprite(new SpriteMaterial({ map: glowTexture('rgba(80,255,160,1)', 'rgba(53,224,139,0)'), blending: AdditiveBlending, depthWrite: false, transparent: true }));
  green.scale.setScalar(1.6); green.position.set(6.4, 4.45, -47.8); scene.add(green);
  const red = new Sprite(new SpriteMaterial({ map: glowTexture('rgba(255,110,90,1)', 'rgba(255,85,68,0)'), blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.25 }));
  red.scale.setScalar(1.1); red.position.set(6.4, 3.95, -47.8); scene.add(red);

  await breathe();
  // Небо: звёзды
  const stars = new BufferGeometry();
  const sp = [];
  for (let i = 0; i < 500; i++) { const a = Math.random() * Math.PI - Math.PI / 2; sp.push(Math.sin(a) * 150, 14 + Math.random() * 70, -40 - Math.cos(a) * 150); }
  stars.setAttribute('position', new Float32BufferAttribute(sp, 3));
  scene.add(new Points(stars, new PointsMaterial({ color: 0xbfc9ff, size: 0.5, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.8 })));

  // Пылинки под фонарями (взимку — м’який сніг + тепла гірлянда вздовж навісів)
  const dustGeo = new BufferGeometry();
  const dp = [];
  const dCount = WINTER ? 320 : 260;
  for (let i = 0; i < dCount; i++) dp.push(-4 + Math.random() * 10, Math.random() * 6.5, 6 - Math.random() * 44);
  dustGeo.setAttribute('position', new Float32BufferAttribute(dp, 3));
  const dust = new Points(dustGeo, new PointsMaterial({
    map: glowTex,
    color: WINTER ? 0xeef6ff : 0xffd9a0,
    size: WINTER ? 0.15 : 0.09,
    transparent: true,
    opacity: WINTER ? 0.85 : 0.7,
    blending: AdditiveBlending,
    depthWrite: false,
  }));
  scene.add(dust);
  if (WINTER) {
    const gp = [], gc = [], pal = [0xffd23f, 0xff9f43, 0xff5544, 0x35e08b], tc = new Color();
    let ci = 0;
    for (let i = 0; i < 8; i++) {
      const z0 = 4 - i * 9.5, z1 = z0 - 9.5;
      for (let s = 0; s < 6; s++) {
        const u = s / 6;
        gp.push(-2.15, 5.15 - Math.sin(u * Math.PI) * 0.55, MathUtils.lerp(z0, z1, u));
        tc.setHex(pal[ci++ % pal.length]);
        gc.push(tc.r, tc.g, tc.b);
      }
    }
    const gg = new BufferGeometry();
    gg.setAttribute('position', new Float32BufferAttribute(gp, 3));
    gg.setAttribute('color', new Float32BufferAttribute(gc, 3));
    scene.add(new Points(gg, new PointsMaterial({
      map: glowTex, size: 0.42, vertexColors: true, transparent: true, opacity: 0.92, blending: AdditiveBlending, depthWrite: false,
    })));
  }

  // Туман-дымка: крупные мягкие спрайты
  const mistTex = glowTexture('rgba(150,170,255,0.5)', 'rgba(150,170,255,0)');
  const mists = [];
  for (let i = 0; i < 10; i++) {
    const m = new Sprite(new SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.08, depthWrite: false }));
    m.scale.set(18, 6, 1); m.position.set(-4 + Math.random() * 12, 1 + Math.random() * 1.5, -8 - i * 7); scene.add(m); mists.push(m);
  }

  await breathe();
  // Поезд
  const train = await buildTarpan(glowTex).catch(() => buildTrain(glowTex));
  train.position.set(4.11, -1.05, reduced ? STOP_Z : START_Z);
  scene.add(train);

  // Герой: GLB-Кирилл, силуэт — только если GLB не загрузился
  const hero = (await kirill) || buildHero();
  hero.position.set(0.5, 0, -5.2); hero.rotation.y = 2.05; // стоит вполоборота и ждёт свой поезд
  scene.add(hero);

  // ---------- Камера и размер ----------
  const base = new Vector3(), look = new Vector3();
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const portrait = w / h < 0.8;
    camera.fov = portrait ? 58 : 42;
    base.set(portrait ? 0.7 : -0.9, portrait ? 2.0 : 2.1, portrait ? 6.0 : 5.6);
    look.set(portrait ? 1.1 : 0.9, portrait ? 0.55 : 1.5, -14);
    camera.updateProjectionMatrix();
  }
  resize();
  const ro = new ResizeObserver(resize); ro.observe(host);

  let px = 0, py = 0;
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; } }, { passive: true });

  // ---------- Цикл ----------
  let visible = true, running = false, raf = 0, t0 = performance.now(), last = t0, slow = 0;
  let arriveStart = t0 + 200;
  const ease = (x) => 1 - Math.pow(1 - x, 3.2);
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (posterShot) now = arriveStart;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = (now - t0) / 1000;
    // адаптивное качество: держим ~50+ fps на слабом железе
    if (dt > 1 / 40) { if (++slow > 45 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); renderer.setPixelRatio(dpr); resize(); slow = 0; } } else slow = Math.max(0, slow - 1);

    if (!reduced) {
      const k = MathUtils.clamp((now - arriveStart) / ARRIVE_MS, 0, 1);
      train.position.z = MathUtils.lerp(START_Z, STOP_Z, ease(k));
      const arriving = 1 - k;
      train.userData.light.intensity = 30 * (0.35 + arriving * 0.65);
      train.userData.beam.material.opacity = 0.035 + 0.06 * arriving;
      const sway = Math.sin(t * (2 * Math.PI / 9));
      camera.position.set(base.x + sway * 0.08 + px * 0.35, base.y + Math.sin(t * 0.5) * 0.03 - py * 0.15, base.z);
      camera.lookAt(look.x + px * 0.6, look.y - py * 0.3, look.z);
      camera.rotateZ(sway * MathUtils.degToRad(0.6) * 0.5);
      hero.userData.breathe && (hero.userData.breathe.scale.y = 1 + Math.sin(t * 1.6) * 0.012);
      hero.userData.mixer?.update(dt);
      if (WINTER) {
        const dPos = dust.geometry.attributes.position.array;
        for (let i = 0; i < dPos.length; i += 3) {
          dPos[i + 1] -= dt * 0.85;
          dPos[i] += Math.sin(t + i) * dt * 0.18;
          if (dPos[i + 1] < 0) dPos[i + 1] = 6.5;
        }
        dust.geometry.attributes.position.needsUpdate = true;
      } else {
        dust.position.y = (t * 0.05) % 0.6; dust.rotation.y = Math.sin(t * 0.05) * 0.02;
      }
      mists.forEach((m, i) => { m.position.x += Math.sin(t * 0.1 + i) * 0.004; });
      halos.forEach((h, i) => { h.material.opacity = 0.85 + Math.sin(t * 7 + i * 3) * 0.03 * (i === 2 ? 4 : 1); });
    } else {
      camera.position.copy(base); camera.lookAt(look);
      train.userData.light.intensity = 12; train.userData.beam.material.opacity = 0.03;
    }
    renderer.render(scene, camera);
  }
  const play = () => { if (!running && visible && !document.hidden) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); } };
  const pause = () => { running = false; cancelAnimationFrame(raf); };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? play() : pause(); }).observe(host);
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : play()));

  await breathe();
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera);
  await breathe();
  t0 = performance.now(); arriveStart = t0 + 200; // поезд начинает прибывать, когда сцена проявляется поверх постера
  play();
  requestAnimationFrame(() => host.setAttribute('data-ready', ''));

  const api = {
    /** Новый вес с табло -> полнота 3D-Кирилла. */
    setWeight(v) { hero.userData.setWeight?.(v); },
    scene, camera, renderer,
  };
  window.__zkPlatform = api;
  return api;
}

function platformLines() {
  const v = [];
  for (let z = 8; z > -150; z -= 1.6) v.push(-4.9, 0.005, z, 1.55, 0.005, z);
  for (let x = -4.6; x < 1.6; x += 1.6) v.push(x, 0.005, 8, x, 0.005, -150);
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(v, 3)); return g;
}
