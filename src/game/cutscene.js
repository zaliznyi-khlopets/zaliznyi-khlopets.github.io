// Катсцена «Нічний перекус» (~11,9 с) перед першим забігом: Лозова, 02:47.
// Використовує реальні моделі гри (детальний кіоск «БУФЕТ 24/7» з 3D-снеками, 3D хот-дог із items.glb, Кирило, тренер і світло ліхтарика).
// Показується раз на пристрій (localStorage zk:intro), ?intro=1 — завжди, ?cutT=<s> — стоп-кадр для автоперевірки.
import {
  Group, Mesh, BoxGeometry, CylinderGeometry, ConeGeometry, PlaneGeometry, BufferAttribute, Color,
  Vector3, MathUtils, MeshBasicMaterial, AdditiveBlending, CanvasTexture, DoubleSide, Sprite, SpriteMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLOW, signTexture } from './world.js';
import { sfx, vibrate } from './audio.js';

const DECK = 0.7;
const KEY = 'zk:intro';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (t) => MathUtils.clamp(t, 0, 1);
const face = (dx, dz) => Math.atan2(-dx, -dz);

function tint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex).convertSRGBToLinear();
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
function part(geo, hex, [x, y, z] = [0, 0, 0], r = [0, 0, 0]) {
  geo.rotateX(r[0]); geo.rotateY(r[1]); geo.rotateZ(r[2]); geo.translate(x, y, z);
  return tint(geo, hex);
}
const box = (w, h, d, hex, at, r) => part(new BoxGeometry(w, h, d), hex, at, r);
const cyl = (rt, rb, h, hex, at, r, seg = 10) => part(new CylinderGeometry(rt, rb, h, seg), hex, at, r);
const merged = (parts, mat) => new Mesh(mergeGeometries(parts), mat);

/** Нічний кіоск «БУФЕТ 24/7» на пероні: ніша з полицями й 3D-снеками, смугастий дашок, таця, лавка й урна. Фасад у +X. */
function makeKiosk(mats, items) {
  const root = new Group();
  const W = 2.6, H = 2.55, D = 1.65;
  const dark = '#141C38', interior = '#0E152B', trim = '#26345E', counter = '#C98B4A', roof = '#1B2A57';
  const winW = W - 0.36;
  const paint = [
    // задня стіна і бічні стійки корпусу (залишаємо глибоку нішу під вітрину спереду)
    box(D - 0.42, H, W, dark, [-0.21, H / 2, 0]),
    box(0.42, 1.05, W, dark, [D / 2 - 0.21, 0.525, 0]),
    box(0.42, 0.48, W, dark, [D / 2 - 0.21, H - 0.24, 0]),
    box(0.42, 1.04, 0.2, dark, [D / 2 - 0.21, 1.56, -(W / 2 - 0.1)]),
    box(0.42, 1.04, 0.2, dark, [D / 2 - 0.21, 1.56, W / 2 - 0.1]),
    // внутрішні стінки, дно й дві полиці в ніші
    box(0.42, 0.05, winW, interior, [D / 2 - 0.2, 1.07, 0]),
    box(0.32, 0.04, winW - 0.06, '#3B486B', [D / 2 - 0.16, 1.32, 0]),
    box(0.32, 0.04, winW - 0.06, '#3B486B', [D / 2 - 0.16, 1.66, 0]),
    // дах та акцентний бортик
    box(D + 0.3, 0.16, W + 0.3, roof, [0.06, H + 0.08, 0]),
    box(D + 0.32, 0.06, W + 0.32, '#FFD23F', [0.06, H + 0.17, 0]),
    // прилавок і металева таця з боку +X
    box(0.56, 0.1, W - 0.12, counter, [D / 2 + 0.2, 1.05, 0]),
    box(0.34, 0.025, 0.46, '#E4E8EE', [D / 2 + 0.2, 1.11, 0]),
    // рама вітрини
    box(0.08, 1.02, 0.1, trim, [D / 2 + 0.02, 1.56, -(W - 0.26) / 2]),
    box(0.08, 1.02, 0.1, trim, [D / 2 + 0.02, 1.56, (W - 0.26) / 2]),
    box(0.08, 0.1, W - 0.18, trim, [D / 2 + 0.02, 2.08, 0]),
    // урна біля прилавка
    cyl(0.18, 0.15, 0.62, '#2A3658', [D / 2 + 0.22, 0.31, -1.62], [0, 0, 0], 10),
    cyl(0.19, 0.19, 0.06, '#FFD23F', [D / 2 + 0.22, 0.62, -1.62], [0, 0, 0], 10),
  ];
  // смугастий червоно-кремовий дашок над вітриною
  for (let i = 0; i < 5; i++) {
    const z = -1.0 + i * 0.5;
    paint.push(box(0.46, 0.055, 0.48, i % 2 === 0 ? '#E2412F' : '#F5EDD6', [D / 2 + 0.25, 2.21, z], [0, 0, -0.28]));
  }
  // тепла підсвічена стінка в глибині ніші та верхня лампа
  const glow = [
    box(0.04, 0.96, winW - 0.06, '#FFE3A8', [D / 2 - 0.36, 1.56, 0]),
    box(0.08, 0.06, winW - 0.14, '#FFF8E2', [D / 2 - 0.1, 2.02, 0]),
  ];
  root.add(merged(paint, mats.paint), merged(glow, mats.glow));

  // реальні 3D-снеки на полицях усередині вітрини
  const snacks = [
    ['item_burger', 0.28, [D / 2 - 0.12, 1.38, -0.58], 0.5],
    ['item_soda', 0.30, [D / 2 - 0.12, 1.38, 0.56], -0.3],
    ['item_shawarma', 0.28, [D / 2 - 0.12, 1.72, 0.04], 0.4],
    ['item_soda', 0.28, [D / 2 - 0.12, 1.72, -0.55], 0.2],
  ];
  for (const [name, sc, pos, ry] of snacks) {
    const m = items.mesh(name);
    m.scale.setScalar(sc);
    m.position.set(...pos);
    m.rotation.y = ry;
    root.add(m);
  }

  const sign = new Mesh(new PlaneGeometry(2.1, 0.52), new MeshBasicMaterial({ map: signTexture('БУФЕТ 24/7'), toneMapped: false, fog: true }));
  sign.position.set(D / 2 + 0.22, H + 0.44, 0);
  sign.rotation.y = Math.PI / 2;
  root.add(sign);

  const spill = new Mesh(
    new PlaneGeometry(4.4, 4.0).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: GLOW, color: 0xffb861, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.55 }),
  );
  spill.position.set(D / 2 + 1.15, 0.015, 0);
  root.add(spill);
  root.userData = { spill };
  return root;
}

function beamTex() {
  // ConeGeometry: v=1 (y=0 на canvas) — вершина конуса біля лінзи; v=0 (y=64) — дальній край
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0.0, 'rgba(255,250,232,0.88)');
  gr.addColorStop(0.22, 'rgba(255,242,205,0.40)');
  gr.addColorStop(0.58, 'rgba(255,232,185,0.10)');
  gr.addColorStop(0.84, 'rgba(255,224,170,0)');
  gr.addColorStop(1.0, 'rgba(255,224,170,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  return new CanvasTexture(c);
}

function makeTorch(mats) {
  const root = new Group();
  root.add(merged([
    cyl(0.022, 0.022, 0.22, '#22262F', [0, 0, 0], [Math.PI / 2, 0, 0]),
    cyl(0.036, 0.026, 0.06, '#C9CED6', [0, 0, 0.13], [Math.PI / 2, 0, 0]),
  ], mats.paint));
  root.add(merged([cyl(0.03, 0.03, 0.006, '#FFF6D8', [0, 0, 0.162], [Math.PI / 2, 0, 0])], mats.glow));
  const cone = new Mesh(
    new ConeGeometry(1.05, 6.2, 20, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 3.25),
    new MeshBasicMaterial({ map: beamTex(), transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.36, side: DoubleSide }),
  );
  const flare = new Sprite(new SpriteMaterial({ map: GLOW, color: 0xfff8e0, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.9 }));
  flare.scale.setScalar(0.55);
  flare.position.set(0, 0, 0.18);
  root.add(cone, flare);
  root.userData = { cone, flare };
  return root;
}

function overlay() {
  const el = document.createElement('div');
  el.className = 'cut'; el.hidden = true; el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <i class="cut__bar cut__bar--top"></i><i class="cut__bar cut__bar--bottom"></i>
    <div class="cut__title">
      <span class="label label--shirt">Лозова</span>
      <span class="flaps flaps--cut" data-len="5" data-k="time"></span>
    </div>
    <div class="cut__bubbles"></div>
    <div class="cut__panel" hidden><i class="cut__lines"></i><b class="cut__stamp">СПАЛИВСЯ!</b></div>
    <b class="cut__count" hidden></b>
    <i class="cut__flash"></i>
    <button class="cut__skip" type="button">Пропустити <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l6 6-6 6M13 6l6 6-6 6"/></svg></button>`;
  document.body.append(el);
  return el;
}

export function installCutscene({ runner, hooks }) {
  const mats = runner.park.materials;
  const set = new Group(); set.visible = false;
  const kiosk = makeKiosk(mats, runner.items); kiosk.position.set(-10.15, DECK, -5.6); set.add(kiosk);
  const hotdog = runner.items.mesh('item_hotdog');
  hotdog.scale.setScalar(0.32);
  hotdog.visible = false;
  set.add(hotdog);
  const torch = makeTorch(mats);
  torch.visible = false;
  set.add(torch);
  const passTrain = new Group();
  const ptHead = runner.park.mesh('tarpan_head');
  const ptCar = runner.park.mesh('tarpan_car');
  ptCar.position.z = 16;
  passTrain.add(ptHead, ptCar);
  passTrain.rotation.y = Math.PI;
  passTrain.visible = false;
  set.add(passTrain);
  runner.scene.add(set);

  const S = { runner, set, kiosk, hotdog, torch, passTrain };
  hooks.beforeRun = async (ctx) => {
    if (!ctx.firstRun) return;
    const q = new URLSearchParams(location.search);
    const force = q.get('intro') === '1' || q.has('cutT');
    let seen = false;
    try { seen = localStorage.getItem(KEY) === '1'; } catch { /* приватний режим */ }
    if ((seen || navigator.webdriver) && !force) return;
    await play(S);
    try { localStorage.setItem(KEY, '1'); } catch { /* приватний режим */ }
  };
  return S;
}

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), vHand = new Vector3();
function bone(actor, name) { let b = null; actor.model.traverse((o) => { if (o.isBone && o.name === name) b = o; }); return b; }

async function play(S) {
  const { runner, set, kiosk, hotdog, torch, passTrain } = S;
  const k = runner.kirill, c = runner.coach, cam = runner.camera;
  const red = reduced();
  const el = overlay();
  const $ = (s) => el.querySelector(s);
  const kHead = bone(k, 'Head'), kHandR = bone(k, 'hand_r'), kHandL = bone(k, 'hand_l');
  const cHead = bone(c, 'Head'), cHandL = bone(c, 'hand_l');

  runner.paused = true;
  set.visible = true;
  const fill = runner.fill;
  const lookAt = new Vector3();
  let skip = false, bullet = false, t = 0, camRoll = 0, fovDelta = 0, shakeT = 0, steamCd = 0;

  // Координати на пероні Лозової між опорами навісу: чистий простір перед буфетом на 390 і 1440
  const K_START = new Vector3(-7.55, DECK, -1.85);
  const K_KIOSK = new Vector3(-8.45, DECK, -5.35);
  const K_EDGE = new Vector3(-5.35, DECK, -2.25);
  const C_ENTER = new Vector3(-6.95, DECK, -0.65);
  const C_SPOT = new Vector3(-7.48, DECK, -3.75);
  const C_EDGE = new Vector3(-4.8, DECK, 4.2);
  const kPos = K_START.clone(), cPos = C_ENTER.clone();
  let kYaw = face(K_KIOSK.x - K_START.x, K_KIOSK.z - K_START.z);
  let cYaw = face(0, -1);
  let dogMode = 'counter'; // 'counter' | 'hand' | 'fly' | 'dropped'
  let dogFlyT = 0, holdEat = false;
  const dogPos = new Vector3(-9.125, DECK + 1.15, -5.6);
  const dogStart = dogPos.clone();
  let torchOn = false, torchSweep = false;

  k.object.position.copy(kPos); k.object.rotation.set(0, kYaw, 0); k.play('Sneak', { fade: 0, timeScale: 0.92 });
  c.object.visible = false; c.shadow.visible = false; c.play('Idle', { fade: 0 });
  hotdog.visible = true; hotdog.scale.setScalar(0.32); hotdog.position.copy(dogPos); hotdog.rotation.set(0, 0.3, 0);
  torch.visible = false;
  passTrain.visible = false;
  cam.up.set(0, 1, 0);

  // --- Бульбашки
  const bubbles = [];
  const anchor = (who) => {
    const a = who === 'kirill' ? kHead : cHead;
    if (a) a.getWorldPosition(v1); else v1.copy(who === 'kirill' ? kPos : cPos).add(new Vector3(0, 1.75, 0));
    v1.y += 0.56;
    return v1;
  };
  function say(who, text, dur = 1.9) {
    for (const b of bubbles) b.t = Math.min(b.t, 0.12);
    const b = document.createElement('p');
    b.className = 'cut__bubble'; b.dataset.who = who;
    b.innerHTML = `<span class="cut__who">${who === 'kirill' ? 'Кирило' : 'Тренер'}</span>`;
    b.append(text);
    $('.cut__bubbles').append(b);
    if (!red) b.animate([{ scale: '.5', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    bubbles.push({ el: b, who, t: dur });
  }
  function placeBubbles(dt) {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.t -= dt;
      if (b.t <= 0) { b.el.remove(); bubbles.splice(i, 1); continue; }
      if (b.t < 0.12) b.el.style.opacity = (b.t / 0.12).toFixed(2);
      const p = anchor(b.who).project(cam);
      const W = innerWidth, H = innerHeight, half = Math.min(W * 0.4, 165);
      let x = (p.x * 0.5 + 0.5) * W, y = (-p.y * 0.5 + 0.5) * H;
      if (p.z > 1 || y < 0) { x = W / 2; y = H * 0.3; }
      x = MathUtils.clamp(x, half + 12, W - half - 12);
      y = MathUtils.clamp(y, H * 0.14 + 72, H * 0.78);
      b.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
  function flash(o = 0.85) {
    if (red) return;
    $('.cut__flash').animate([{ opacity: o }, { opacity: 0 }], { duration: 360, easing: 'cubic-bezier(.16,1,.3,1)' });
  }

  // --- 5-кадрова розкадровка (~11,9 с: деталізований буфет, хот-дог у рота, bullet-time та потяг на сусідній колії)
  const portrait = () => cam.aspect < 0.8;
  const shots = [];
  const shot = (dur, from, to, enter, tick, opts = {}) => shots.push({ dur, from, to, enter, tick, fov: opts.fov ?? null });
  const pose = (p, l) => ({ p: new Vector3(...p), l: new Vector3(...l) });
  const ev = (lt, at, fn) => lt >= at && !fn.done && (fn.done = true, fn());

  // Кадр 1 (0.0–2.3 с): Нічний перон, Кирило скрадається до «БУФЕТ 24/7» і комічно озирається через плече
  const titleOut = () => $('.cut__title')?.setAttribute('data-out', '');
  shot(2.3, pose([-6.05, DECK + 1.95, 1.85], [-9.25, DECK + 2.05, -5.45]), pose([-6.65, DECK + 1.56, -1.95], [-9.15, DECK + 1.45, -5.45]), () => {
    runner.world.goTo(0, true);
    fill.intensity = 1.5; fill.color.set(0xffb861);
    fill.position.set(-8.5, DECK + 2.2, -5.6); fill.target.position.set(-8.1, DECK + 1.1, -4.1);
  }, (lt) => {
    const f = easeIO(clamp01(lt / 2.2));
    kPos.lerpVectors(K_START, K_KIOSK, f);
    const baseYaw = face(K_KIOSK.x - K_START.x, K_KIOSK.z - K_START.z);
    const lookBack = lt >= 0.75 && lt <= 1.45 ? Math.sin(((lt - 0.75) / 0.7) * Math.PI) * 0.75 : 0;
    kYaw = baseYaw + lookBack;
    ev(lt, 1.95, titleOut);
  });

  // Кадр 2 (2.3–5.2 с): Тісний 3/4 великий план — Кирило підносить гарячий хот-дог, потім холодний промінь ріже кадр
  const startEat = () => { k.play('Eat', { fade: 0.18, timeScale: 0.68 }); holdEat = true; };
  const grabDog = () => { dogMode = 'hand'; hotdog.scale.setScalar(0.30); };
  const lTempt = () => say('kirill', 'Лише один шматочок…', 2.0);
  const warnTorch = () => { torchOn = true; torchSweep = true; sfx.torch(); flash(0.35); };
  shot(2.9, pose([-6.95, DECK + 1.48, -3.75], [-8.52, DECK + 1.38, -5.35]), pose([-7.12, DECK + 1.44, -4.05], [-8.52, DECK + 1.38, -5.35]), () => {
    kPos.copy(K_KIOSK);
    kYaw = face(0.72, 0.78);
    dogMode = 'counter';
    holdEat = false;
    hotdog.scale.setScalar(0.32);
    hotdog.position.copy(dogPos); hotdog.rotation.set(0, 0.35, 0);
    k.play('Idle', { fade: 0.18 });
  }, (lt) => {
    ev(lt, 0.32, startEat);
    ev(lt, 0.48, grabDog);
    ev(lt, 0.55, lTempt);
    ev(lt, 2.05, warnTorch);
    if (lt >= 2.05) {
      // Кирило завмирає посеред укусу під холодним променем
      fill.color.set(0xeef6ff); fill.intensity = 2.3;
    }
  }, { fov: [54, 42] });

  // Кадр 3 (5.2–8.1 с): Вбігання тренера + вибух хот-дога + bullet-time 0.15× «СПАЛИВСЯ!»
  const bust = () => {
    holdEat = false;
    sfx.whistle(); vibrate([40, 30, 40]);
    torchOn = true; torchSweep = false; flash(0.88); shakeT = 0.32;
    cPos.copy(C_SPOT); cYaw = face(K_KIOSK.x - C_SPOT.x, K_KIOSK.z - C_SPOT.z);
    c.play('Wave', { fade: 0.1, timeScale: 0.45 });
    runner.burst(cPos.x, DECK + 0.08, cPos.z, 0xc8b89a, 10, 2.4, 1.8);
    kYaw = face(C_SPOT.x - K_KIOSK.x, C_SPOT.z - K_KIOSK.z);
    k.play('Caught', { fade: 0.1 });
    dogStart.copy(hotdog.position);
    runner.burst(dogStart.x, dogStart.y, dogStart.z, 0xffd23f, 8, 1.8, 2.4);
    dogMode = 'fly'; dogFlyT = 0;
    say('coach', 'КИРИЛЕ!!! 02:47!!', 2.2);
  };
  const bulletOn = () => {
    bullet = true; flash(0.92); sfx.caught(); shakeT = 0.25;
    $('.cut__panel').hidden = false;
    if (!red) $('.cut__stamp').animate([
      { transform: 'rotate(-10deg) scale(2.4)', opacity: 0 },
      { transform: 'rotate(-10deg) scale(.92)', opacity: 1, offset: 0.7 },
      { transform: 'rotate(-10deg) scale(1)', opacity: 1 },
    ], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
  };
  const bulletOff = () => { bullet = false; $('.cut__panel').hidden = true; };
  shot(2.9, pose([-6.45, DECK + 1.18, -7.25], [-7.95, DECK + 1.28, -4.55]), pose([-6.75, DECK + 1.28, -6.70], [-7.95, DECK + 1.28, -4.55]), () => {
    cPos.copy(C_ENTER);
    cYaw = face(C_SPOT.x - C_ENTER.x, C_SPOT.z - C_ENTER.z);
    c.object.visible = true; c.shadow.visible = true;
    c.play('Sprint', { fade: 0, timeScale: 1.15 });
    torchOn = true; torchSweep = true;
  }, (lt) => {
    if (lt < 0.55) {
      cPos.lerpVectors(C_ENTER, C_SPOT, easeIO(lt / 0.55));
      cYaw = face(C_SPOT.x - C_ENTER.x, C_SPOT.z - C_ENTER.z);
    }
    ev(lt, 0.55, bust);
    ev(lt, 0.95, bulletOn);
    ev(lt, 2.35, bulletOff);
    const rollTarget = lt >= 0.95 && lt < 2.35 ? -0.066 : 0;
    camRoll = MathUtils.lerp(camRoll, rollTarget, lt >= 2.35 ? 0.28 : 0.22);
    const fovTarget = lt >= 0.95 && lt < 2.35 ? -3 : 0;
    fovDelta = MathUtils.lerp(fovDelta, fovTarget, 0.22);
  });

  // Кадр 4 (8.1–10.3 с): Кирило стрибає з перону, на 2-й колії (x = 3.3) пролітає освітлений «Тарпан», тренер — навздогін
  const bolt = () => {
    bullet = false; $('.cut__panel').hidden = true;
    camRoll = 0; fovDelta = 0; cam.up.set(0, 1, 0);
    say('kirill', 'МЕНІ НА ПОТЯГ!', 1.7);
    sfx.horn();
    k.play('Sprint', { fade: 0.12 });
    c.play('Sprint', { fade: 0.12 });
    passTrain.visible = true;
    passTrain.position.set(3.3, 0, 18);
  };
  const kLeap = () => { k.play('Jump', { fade: 0.08, timeScale: 1.15 }); sfx.jump(); };
  const landBurst = () => {
    kPos.set(0, 0, 0); kYaw = 0; k.play('Sprint', { fade: 0.1 });
    runner.burst(0, 0.15, 0, 0xc8b89a, 14, 3.2, 3.4);
    sfx.land(0.85);
  };
  const cLeap = () => { c.play('Jump', { fade: 0.08, timeScale: 1.15 }); };
  const cLand = () => { c.play('Run', { fade: 0.1 }); };
  shot(2.2, pose([-2.1, DECK + 1.55, 3.3], [-5.4, DECK + 1.0, -3.0]), pose([1.2, 2.28, 6.2], [0.2, 1.05, -3.5]), bolt, (lt) => {
    const pt = clamp01(lt / 2.2);
    passTrain.position.set(3.3, 0, MathUtils.lerp(14, -48, pt));
    if (pt >= 1) passTrain.visible = false;

    if (lt < 0.68) {
      const f1 = easeIO(lt / 0.68);
      kPos.set(MathUtils.lerp(K_KIOSK.x, K_EDGE.x, f1), DECK, MathUtils.lerp(K_KIOSK.z, K_EDGE.z, f1));
      kYaw = face(K_EDGE.x - K_KIOSK.x, K_EDGE.z - K_KIOSK.z);
    } else if (lt < 1.50) {
      ev(lt, 0.68, kLeap);
      const jf = (lt - 0.68) / 0.82, ej = easeIO(jf);
      kPos.set(MathUtils.lerp(K_EDGE.x, 0, ej), MathUtils.lerp(DECK, 0, jf) + Math.sin(jf * Math.PI) * 1.28, MathUtils.lerp(K_EDGE.z, 0, ej));
      kYaw = face(-kPos.x, -kPos.z - 2.2);
    } else {
      ev(lt, 1.50, landBurst);
    }

    if (lt >= 0.25 && lt < 1.35) {
      const cf = easeIO((lt - 0.25) / 1.1);
      cPos.set(MathUtils.lerp(C_SPOT.x, C_EDGE.x, cf), DECK, MathUtils.lerp(C_SPOT.z, C_EDGE.z, cf));
      cYaw = face(C_EDGE.x - C_SPOT.x, C_EDGE.z - C_SPOT.z);
    } else if (lt >= 1.35 && lt < 2.05) {
      ev(lt, 1.35, cLeap);
      const cf2 = (lt - 1.35) / 0.70, ec2 = easeIO(cf2);
      cPos.set(MathUtils.lerp(C_EDGE.x, 0, ec2), MathUtils.lerp(DECK, 0, cf2) + Math.sin(cf2 * Math.PI) * 1.05, MathUtils.lerp(C_EDGE.z, 12.5, ec2));
      cYaw = face(-cPos.x, -cPos.z);
    } else if (lt >= 2.05) {
      ev(lt, 2.05, cLand);
      cPos.set(0, 0, 12.5); cYaw = 0;
    }
  });

  // Кадр 5 (10.3–11.9 с): Камера стає за спину Кирила, смуги з'їжджають, 3 · 2 · 1 → втеча
  const counts = [0, 1, 2].map((i) => () => {
    const n = $('.cut__count'); n.hidden = false; n.textContent = String(3 - i); sfx.tick();
    if (!red) n.animate([{ transform: 'scale(1.7)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
  });
  shot(1.6, null, null, () => {
    el.setAttribute('data-bars-out', '');
    passTrain.visible = false;
    cam.up.set(0, 1, 0); camRoll = 0; fovDelta = 0;
    kPos.set(0, 0, 0); kYaw = 0; k.play('Idle', { fade: 0.15 });
    cPos.set(0, 0, 14); cYaw = 0; c.play('Run', { fade: 0.1 });
  }, (lt) => {
    const f = easeIO(clamp01(lt / 1.52));
    const port = portrait();
    const back = port ? 8.8 : 8.6, up = port ? 5.0 : 4.9;
    cam.position.set(MathUtils.lerp(1.35, 0, f), MathUtils.lerp(2.35, up, f), MathUtils.lerp(6.0, back, f));
    lookAt.set(0, MathUtils.lerp(1.05, port ? 0.9 : 1.2, f), MathUtils.lerp(-0.5, -12, f));
    cam.up.set(0, 1, 0);
    cam.lookAt(lookAt);
    cam.fov = MathUtils.lerp(port ? 60 : 48, port ? 66 : 58, f);
    cam.updateProjectionMatrix();
    cPos.z = MathUtils.lerp(14, 16, f);
    counts.forEach((fn, i) => ev(lt, 0.08 + i * 0.46, fn));
  });

  // --- Програвання
  let si = -1, st = 0;
  const begin = (i) => {
    si = i; st = 0;
    const s = shots[i];
    s.enter?.();
    for (const f of Object.values(s)) if (typeof f === 'function') f.done = false;
  };
  const openedAt = performance.now();
  const onSkip = (e) => {
    if (performance.now() - openedAt < 350) return;
    if (e.type === 'keydown' && !['Escape', 'Space', 'Enter'].includes(e.code)) return;
    e.preventDefault?.(); skip = true;
  };
  el.addEventListener('pointerdown', onSkip);
  addEventListener('keydown', onSkip);
  el.hidden = false; el.dataset.on = '';

  const hold = parseFloat(new URLSearchParams(location.search).get('cutT'));
  const { setFlaps } = await import('../flap.js');
  setFlaps($('[data-k="time"]'), '02:47', { animate: !red && !(hold >= 0), label: '02:47' });
  await new Promise((resolve) => {
    let last = performance.now(), total = 0;
    begin(0);
    const step = (dt) => {
      const simDt = bullet ? dt * 0.15 : dt;
      t += simDt;
      st += dt; total += dt;
      let s = shots[si];
      if (st >= s.dur) { if (si + 1 >= shots.length) return false; begin(si + 1); s = shots[si]; }
      s.tick?.(st, dt);

      k.update(simDt); c.update(simDt);
      if (holdEat && k.current && k.current === k.actions.Eat && k.current.time >= 0.74) {
        k.current.time = 0.64 + Math.sin((st - 1.1) * 5.0) * 0.08;
        k.mixer.update(0);
      }
      k.object.position.copy(kPos); k.object.rotation.set(0, kYaw, 0);
      c.object.position.copy(cPos); c.object.rotation.set(0, cYaw, 0);
      k.object.updateMatrixWorld(true); c.object.updateMatrixWorld(true);
      c.updateProps?.();
      k.shadow.position.set(kPos.x, kPos.y > 0.3 ? DECK + 0.02 : 0.02, kPos.z);
      c.shadow.position.set(cPos.x, cPos.y > 0.3 ? DECK + 0.02 : 0.02, cPos.z);

      // Хот-дог: на прилавку → у піднятій руці біля рота → злітає в bullet-time при переляку
      if (dogMode === 'hand' && kHead) {
        kHead.getWorldPosition(v1);
        if (kHandR && kHandL) {
          kHandR.getWorldPosition(v2);
          kHandL.getWorldPosition(vHand);
          if (vHand.distanceToSquared(v1) < v2.distanceToSquared(v1)) v2.copy(vHand);
        } else if (kHandR) {
          kHandR.getWorldPosition(v2);
        } else {
          v2.copy(v1);
        }
        v3.set(v1.x - Math.sin(kYaw) * 0.2, v1.y - 0.07, v1.z - Math.cos(kYaw) * 0.2);
        hotdog.position.lerpVectors(v2, v3, 0.42);
        hotdog.rotation.set(0.12, kYaw + Math.PI / 2, 0.18);
      } else if (dogMode === 'fly') {
        dogFlyT += simDt;
        hotdog.position.set(dogStart.x + dogFlyT * 0.9, Math.max(DECK + 0.06, dogStart.y + dogFlyT * 3.3 - 4.9 * dogFlyT * dogFlyT), dogStart.z + dogFlyT * 0.45);
        hotdog.rotation.set(dogFlyT * 7, dogFlyT * 5, dogFlyT * 4);
        if (hotdog.position.y <= DECK + 0.07) dogMode = 'dropped';
      }

      if (si === 0 && !red && dogMode === 'counter') {
        steamCd -= simDt;
        if (steamCd <= 0) {
          steamCd = 0.32;
          runner.burst(hotdog.position.x, hotdog.position.y + 0.14, hotdog.position.z, 0xfff5e0, 1, 0.06, 0.5);
        }
      }

      torch.visible = torchOn;
      if (torchOn) {
        if (torchSweep) {
          v1.set(-6.75, DECK + 1.24, -1.9);
          v2.set(-8.75, DECK + 1.26 + Math.sin(t * 4.5) * 0.22, -5.2 + Math.sin(t * 3.1) * 0.72);
          if (c.object.visible && cHandL) cHandL.getWorldPosition(v1);
        } else {
          if (cHandL) cHandL.getWorldPosition(v1);
          else v1.set(cPos.x - Math.sin(cYaw) * 0.28, DECK + 1.05, cPos.z - Math.cos(cYaw) * 0.28);
          if (kHead) kHead.getWorldPosition(v2); else v2.copy(kPos).add(new Vector3(0, 1.5, 0));
          v2.y -= 0.14;
        }
        torch.position.copy(v1);
        torch.lookAt(v2);
        const pulse = red ? 0.34 : 0.34 + Math.sin(t * 14) * 0.025;
        torch.userData.cone.material.opacity = pulse;
        fill.color.set(torchSweep ? 0xeef6ff : 0xfff0d4);
        fill.intensity = torchSweep ? 2.1 : 2.5;
        fill.position.copy(v1); fill.target.position.copy(v2);
      }
      kiosk.userData.spill.material.opacity = 0.5 + Math.sin(t * 2.1) * 0.05;
      runner.updateFx(simDt);

      if (s.from) {
        const f = red ? 0 : easeIO(clamp01(st / s.dur));
        cam.position.lerpVectors(s.from.p, s.to.p, f);
        lookAt.lerpVectors(s.from.l, s.to.l, f);
        if (portrait()) cam.position.sub(lookAt).multiplyScalar(si === 2 ? 1.48 : 1.15).add(lookAt);
        if (si <= 2) cam.position.x = Math.min(cam.position.x, -6.35);
        if (!red && !bullet) { cam.position.x += Math.sin(t * 1.1) * 0.012; cam.position.y += Math.sin(t * 1.5) * 0.01; }
        if (shakeT > 0 && !red) { shakeT = Math.max(0, shakeT - dt); cam.position.x += (Math.random() - 0.5) * shakeT * 0.24; cam.position.y += (Math.random() - 0.5) * shakeT * 0.24; }
        cam.up.set(Math.sin(camRoll), Math.cos(camRoll), 0);
        cam.lookAt(lookAt);
        const baseFov = s.fov ? (portrait() ? s.fov[0] : s.fov[1]) : (portrait() ? 60 : 48);
        cam.fov = baseFov + fovDelta;
        cam.updateProjectionMatrix();
      }
      runner.world.update(simDt, 0, cam);
      return true;
    };
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (skip) { resolve(); return; }
      if (hold >= 0) { while (total < hold) { if (!step(1 / 60)) break; placeBubbles(1 / 60); } step(0); }
      else if (!step(dt)) { resolve(); return; }
      runner.draw();
      placeBubbles(hold >= 0 ? 0 : dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });

  // --- Повертаємо сцену точно в стартову позицію раннера
  el.removeEventListener('pointerdown', onSkip);
  removeEventListener('keydown', onSkip);
  cam.up.set(0, 1, 0);
  set.visible = false; torch.visible = false; hotdog.visible = false; hotdog.scale.setScalar(0.32); passTrain.visible = false;
  k.object.position.set(0, 0, 0); k.object.rotation.set(0, 0, 0); k.play('Idle', { fade: 0 });
  c.object.visible = false; c.shadow.visible = false; c.play('Idle', { fade: 0 });
  runner.placeHeroes(0); runner.updateCamera(0, true);
  runner.paused = false; runner.pausedDrawn = false;
  runner.draw();
  el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: red ? 120 : 220, easing: 'cubic-bezier(.83,0,.17,1)' }).finished.finally(() => el.remove());
}

