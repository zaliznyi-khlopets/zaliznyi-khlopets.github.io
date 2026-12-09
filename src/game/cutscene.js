// Катсцена «Нічний перекус» (9,5 с) перед першим забігом: Лозова, 02:47.
// Використовує реальні моделі гри (кіоск на матеріалах парку, 3D хот-дог із items.glb, Кирило, тренер і світло ліхтарика).
// Показується раз на пристрій (localStorage zk:intro), ?intro=1 — завжди, ?cutT=<s> — стоп-кадр для автоперевірки.
import {
  Group, Mesh, BoxGeometry, CylinderGeometry, ConeGeometry, PlaneGeometry, BufferAttribute, Color,
  Vector3, MathUtils, MeshBasicMaterial, AdditiveBlending, CanvasTexture, DoubleSide,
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

/** Нічний кіоск «БУФЕТ 24/7» на пероні: темний корпус, тепле вітринне вікно, прилавок, пляма світла. Фасад у +X. */
function makeKiosk(mats) {
  const root = new Group();
  const W = 2.6, H = 2.55, D = 1.65;
  const dark = '#141C38', trim = '#26345E', counter = '#C98B4A', roof = '#1B2A57';
  const paint = [
    box(D, H, W, dark, [0, H / 2, 0]),
    box(D + 0.3, 0.16, W + 0.3, roof, [0.06, H + 0.08, 0]),
    box(D + 0.32, 0.06, W + 0.32, '#FFD23F', [0.06, H + 0.17, 0]),
    // прилавок і рама вікна з боку +X
    box(0.45, 0.1, W - 0.2, counter, [D / 2 + 0.16, 1.05, 0]),
    box(0.08, 1.02, 0.12, trim, [D / 2 + 0.02, 1.56, -(W - 0.3) / 2]),
    box(0.08, 1.02, 0.12, trim, [D / 2 + 0.02, 1.56, (W - 0.3) / 2]),
    box(0.08, 0.1, W - 0.2, trim, [D / 2 + 0.02, 2.08, 0]),
  ];
  // вітрина, що світиться теплим бурштином (без зайвих точкових джерел світла)
  const glow = [
    box(0.04, 0.96, W - 0.42, '#FFE0A6', [D / 2 + 0.01, 1.56, 0]),
    box(0.06, 0.08, W - 0.3, '#FFF6DA', [D / 2 + 0.14, 2.02, 0]),
  ];
  root.add(merged(paint, mats.paint), merged(glow, mats.glow));
  const sign = new Mesh(new PlaneGeometry(2.1, 0.52), new MeshBasicMaterial({ map: signTexture('БУФЕТ 24/7'), toneMapped: false, fog: true }));
  sign.position.set(D / 2 + 0.22, H + 0.44, 0);
  sign.rotation.y = Math.PI / 2;
  root.add(sign);

  const spill = new Mesh(
    new PlaneGeometry(4.2, 3.8).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: GLOW, color: 0xffb861, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.55 }),
  );
  spill.position.set(D / 2 + 1.15, 0.015, 0);
  root.add(spill);
  root.userData = { spill };
  return root;
}

function beamTex() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,240,200,0)');
  gr.addColorStop(0.75, 'rgba(255,236,190,0.55)');
  gr.addColorStop(1, 'rgba(255,248,225,1)');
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
    new MeshBasicMaterial({ map: beamTex(), transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.34, side: DoubleSide }),
  );
  root.add(cone);
  root.userData = { cone };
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
    <div class="cut__panel" hidden><b class="cut__stamp">СПАЛИВСЯ!</b></div>
    <b class="cut__count" hidden></b>
    <i class="cut__flash"></i>
    <button class="cut__skip" type="button">Пропустити <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l6 6-6 6M13 6l6 6-6 6"/></svg></button>`;
  document.body.append(el);
  return el;
}

export function installCutscene({ runner, hooks }) {
  const mats = runner.park.materials;
  const set = new Group(); set.visible = false;
  const kiosk = makeKiosk(mats); kiosk.position.set(-10.85, DECK, -5.0); set.add(kiosk);
  const hotdog = runner.items.mesh('item_hotdog');
  hotdog.scale.setScalar(0.34);
  hotdog.visible = false;
  set.add(hotdog);
  const torch = makeTorch(mats);
  torch.visible = false;
  set.add(torch);
  runner.scene.add(set);

  const S = { runner, set, kiosk, hotdog, torch };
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

const v1 = new Vector3(), v2 = new Vector3();
function bone(actor, name) { let b = null; actor.model.traverse((o) => { if (o.isBone && o.name === name) b = o; }); return b; }

async function play(S) {
  const { runner, set, kiosk, hotdog, torch } = S;
  const k = runner.kirill, c = runner.coach, cam = runner.camera;
  const red = reduced();
  const el = overlay();
  const $ = (s) => el.querySelector(s);
  const kHead = bone(k, 'Head'), kHand = bone(k, 'hand_r'), cHead = bone(c, 'Head'), cHand = bone(c, 'hand_r');

  runner.paused = true;
  set.visible = true;
  const fill = runner.fill;
  const lookAt = new Vector3();
  let skip = false, frozen = false, t = 0;

  // Координати на пероні Лозової між опорами навісу (z = 0 і z = -10): нуль перекриттів на 390 і 1440
  const K_START = new Vector3(-8.0, DECK, -1.9);
  const K_KIOSK = new Vector3(-9.1, DECK, -4.75);
  const C_SPOT = new Vector3(-7.75, DECK, -3.45);
  const kPos = K_START.clone(), cPos = new Vector3(-7.45, DECK, 2.0);
  let kYaw = face(K_KIOSK.x - K_START.x, K_KIOSK.z - K_START.z);
  let cYaw = face(0, -1);
  let dogMode = 'counter'; // 'counter' | 'fly' | 'dropped'
  let dogFlyT = 0;
  const dogPos = new Vector3(-9.92, DECK + 1.15, -5.0);
  let torchOn = false;

  k.object.position.copy(kPos); k.object.rotation.set(0, kYaw, 0); k.play('Sneak', { fade: 0 });
  c.object.visible = false; c.shadow.visible = false; c.play('Idle', { fade: 0 });
  hotdog.visible = true; hotdog.position.copy(dogPos); hotdog.rotation.set(0, 0.3, 0);
  torch.visible = false;

  // --- Бульбашки
  const bubbles = [];
  const anchor = (who) => {
    const a = who === 'kirill' ? kHead : cHead;
    if (a) a.getWorldPosition(v1); else v1.copy(who === 'kirill' ? kPos : cPos).add(new Vector3(0, 1.75, 0));
    v1.y += 0.42;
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
      if (!frozen) b.t -= dt;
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

  // --- 5-кадрова розкадровка (9,5 с, чисті плани без перекриттів на 390×844 і 1440×900)
  const portrait = () => cam.aspect < 0.8;
  const shots = [];
  const shot = (dur, from, to, enter, tick) => shots.push({ dur, from, to, enter, tick });
  const pose = (p, l) => ({ p: new Vector3(...p), l: new Vector3(...l) });
  const ev = (lt, at, fn) => lt >= at && !fn.done && (fn.done = true, fn());

  // Кадр 1 (0.0–1.8 с): Загальний план у прольоті між опорами, Кирило скрадається до «БУФЕТ 24/7»
  const titleOut = () => $('.cut__title')?.setAttribute('data-out', '');
  shot(1.8, pose([-6.7, DECK + 1.55, -1.2], [-9.8, DECK + 1.35, -5.0]), pose([-7.25, DECK + 1.52, -2.5], [-9.8, DECK + 1.35, -5.0]), () => {
    runner.world.goTo(0, true);
    fill.intensity = 1.45; fill.color.set(0xffb861);
    fill.position.set(-9.2, DECK + 2.2, -5.0); fill.target.position.set(-8.6, DECK + 1.1, -3.5);
  }, (lt) => {
    const f = easeIO(clamp01(lt / 1.75));
    kPos.lerpVectors(K_START, K_KIOSK, f);
    kYaw = face(K_KIOSK.x - K_START.x, K_KIOSK.z - K_START.z);
    ev(lt, 1.55, titleOut);
  });

  // Кадр 2 (1.8–4.0 с): Крупний 3/4 план обличчя й футболки Кирила під теплим світлом кіоску + хот-дог на прилавку
  const lTempt = () => say('kirill', 'Лише один шматочок…', 2.0);
  shot(2.2, pose([-7.45, DECK + 1.52, -3.1], [-9.35, DECK + 1.35, -4.85]), pose([-7.55, DECK + 1.5, -3.3], [-9.35, DECK + 1.38, -4.85]), () => {
    kPos.copy(K_KIOSK);
    kYaw = face(0.7, 0.75);
    dogMode = 'counter';
    hotdog.position.copy(dogPos); hotdog.rotation.set(0, 0.35, 0);
    k.play('Eat', { fade: 0.2 });
  }, (lt) => {
    ev(lt, 0.25, lTempt);
  });

  // Кадр 3 (4.0–6.2 с): Боковий план — видно І тренера з ліхтариком, І Кирила з хот-догом + штамп «СПАЛИВСЯ!»
  const bust = () => {
    sfx.torch(); sfx.whistle(); vibrate([40, 30, 40]);
    torchOn = true; flash(0.85);
    cPos.copy(C_SPOT); cYaw = face(K_KIOSK.x - C_SPOT.x, K_KIOSK.z - C_SPOT.z);
    c.object.visible = true; c.shadow.visible = true; c.play('Idle', { fade: 0 });
    kYaw = face(C_SPOT.x - K_KIOSK.x, C_SPOT.z - K_KIOSK.z);
    k.play('Caught', { fade: 0.1 });
    dogMode = 'fly'; dogFlyT = 0;
    say('coach', 'КИРИЛЕ!!! 02:47!!', 1.9);
  };
  const freezeOn = () => {
    frozen = true; flash(0.95); sfx.caught();
    $('.cut__panel').hidden = false;
    if (!red) $('.cut__stamp').animate([
      { transform: 'rotate(-10deg) scale(2.4)', opacity: 0 },
      { transform: 'rotate(-10deg) scale(.92)', opacity: 1, offset: 0.7 },
      { transform: 'rotate(-10deg) scale(1)', opacity: 1 },
    ], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
  };
  const freezeOff = () => { frozen = false; $('.cut__panel').hidden = true; };
  shot(2.2, pose([-6.8, DECK + 1.72, -7.25], [-8.45, DECK + 1.25, -4.15]), pose([-6.95, DECK + 1.68, -6.95], [-8.45, DECK + 1.28, -4.15]), null, (lt) => {
    ev(lt, 0.1, bust);
    ev(lt, 0.65, freezeOn);
    ev(lt, 1.85, freezeOff);
  });

  // Кадр 4 (6.2–8.0 с): Кирило зривається до колій («МЕНІ НА ПОТЯГ!»), стрибок на колію, гудок «Тарпана»
  const bolt = () => {
    say('kirill', 'МЕНІ НА ПОТЯГ!', 1.5);
    sfx.horn();
    k.play('Sprint', { fade: 0.12 });
    c.play('Run', { fade: 0.15 });
  };
  const landBurst = () => {
    runner.burst(0, 0.15, 0, 0xc8b89a, 12, 3.0, 3.2);
    sfx.land(0.7);
  };
  shot(1.8, pose([-3.1, DECK + 2.0, -0.5], [-6.6, DECK + 1.0, -3.6]), pose([1.4, 2.5, 6.2], [-0.2, 1.0, -0.2]), bolt, (lt) => {
    const f = clamp01(lt / 1.45);
    const jumpArc = f > 0.38 ? Math.sin(clamp01((f - 0.38) / 0.62) * Math.PI) * 1.15 : 0;
    kPos.set(MathUtils.lerp(K_KIOSK.x, 0, easeIO(f)), MathUtils.lerp(DECK, 0, clamp01((f - 0.35) / 0.65)) + jumpArc, MathUtils.lerp(K_KIOSK.z, 0, easeIO(f)));
    kYaw = face(-kPos.x + (f > 0.85 ? 0 : 0.1), -kPos.z - (f > 0.85 ? 2 : 0.2));
    const cf = clamp01((lt - 0.35) / 1.4);
    cPos.set(MathUtils.lerp(C_SPOT.x, 0, easeIO(cf)), MathUtils.lerp(DECK, 0, clamp01((cf - 0.45) / 0.55)), MathUtils.lerp(C_SPOT.z, 11.5, easeIO(cf)));
    cYaw = face(kPos.x - cPos.x, kPos.z - cPos.z);
    ev(lt, 1.45, landBurst);
  });

  // Кадр 5 (8.0–9.5 с): Камера плавно стає за спину Кирила, смуги з'їжджають, 3 · 2 · 1 → втеча
  const counts = [0, 1, 2].map((i) => () => {
    const n = $('.cut__count'); n.hidden = false; n.textContent = String(3 - i); sfx.tick();
    if (!red) n.animate([{ transform: 'scale(1.7)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
  });
  shot(1.5, null, null, () => {
    el.setAttribute('data-bars-out', '');
    kPos.set(0, 0, 0); kYaw = 0; k.play('Idle', { fade: 0.15 });
    cPos.set(0, 0, 14); cYaw = 0; c.play('Run', { fade: 0.1 });
  }, (lt) => {
    const f = easeIO(clamp01(lt / 1.45));
    const port = portrait();
    const back = port ? 8.8 : 8.6, up = port ? 5.0 : 4.9;
    cam.position.set(MathUtils.lerp(1.6, 0, f), MathUtils.lerp(2.5, up, f), MathUtils.lerp(6.2, back, f));
    lookAt.set(0, MathUtils.lerp(1.0, port ? 0.9 : 1.2, f), MathUtils.lerp(-0.2, -12, f));
    cam.lookAt(lookAt);
    cam.fov = MathUtils.lerp(port ? 60 : 48, port ? 66 : 58, f);
    cam.updateProjectionMatrix();
    cPos.z = MathUtils.lerp(14, 16, f);
    counts.forEach((fn, i) => ev(lt, 0.05 + i * 0.46, fn));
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
      if (!frozen) t += dt;
      st += dt; total += dt;
      let s = shots[si];
      if (st >= s.dur) { if (si + 1 >= shots.length) return false; begin(si + 1); s = shots[si]; }
      s.tick?.(st, dt);

      if (!frozen) { k.update(dt); c.update(dt); }
      k.object.position.copy(kPos); k.object.rotation.set(0, kYaw, 0);
      c.object.position.copy(cPos); c.object.rotation.set(0, cYaw, 0);
      k.object.updateMatrixWorld(true); c.object.updateMatrixWorld(true);
      c.updateProps?.();
      k.shadow.position.set(kPos.x, kPos.y > 0.3 ? DECK + 0.02 : 0.02, kPos.z);
      c.shadow.position.set(cPos.x, cPos.y > 0.3 ? DECK + 0.02 : 0.02, cPos.z);

      // Хот-дог: на прилавку → злітає при переляку
      if (dogMode === 'fly') {
        if (!frozen) dogFlyT += dt;
        hotdog.position.set(dogPos.x + dogFlyT * 0.85, Math.max(DECK + 0.06, dogPos.y + dogFlyT * 2.5 - 4.9 * dogFlyT * dogFlyT), dogPos.z + dogFlyT * 0.45);
        hotdog.rotation.set(dogFlyT * 7, dogFlyT * 5, dogFlyT * 4);
        if (hotdog.position.y <= DECK + 0.07) dogMode = 'dropped';
      }

      torch.visible = torchOn;
      if (torchOn && cHand) {
        cHand.getWorldPosition(v1); torch.position.copy(v1);
        if (kHead) kHead.getWorldPosition(v2); else v2.copy(kPos).add(new Vector3(0, 1.5, 0));
        v2.y -= 0.15; torch.lookAt(v2);
        torch.userData.cone.material.opacity = red ? 0.3 : 0.3 + Math.sin(t * 14) * 0.025;
        fill.color.set(0xffe8c2); fill.intensity = 2.4;
        fill.position.copy(v1); fill.target.position.copy(v2);
      }
      kiosk.userData.spill.material.opacity = 0.5 + Math.sin(t * 2.1) * 0.05;
      runner.updateFx(dt);

      if (s.from) {
        const f = red ? 0 : easeIO(clamp01(st / s.dur));
        cam.position.lerpVectors(s.from.p, s.to.p, f);
        lookAt.lerpVectors(s.from.l, s.to.l, f);
        if (portrait()) cam.position.sub(lookAt).multiplyScalar(si === 2 ? 1.48 : 1.15).add(lookAt);
        if (si <= 2) cam.position.x = Math.min(cam.position.x, -6.35);
        if (!red && !frozen) { cam.position.x += Math.sin(t * 1.1) * 0.012; cam.position.y += Math.sin(t * 1.5) * 0.01; }
        cam.lookAt(lookAt);
        cam.fov = portrait() ? 60 : 48; cam.updateProjectionMatrix();
      }
      if (!frozen) runner.world.update(dt, 0, cam);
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
  set.visible = false; torch.visible = false; hotdog.visible = false;
  k.object.position.set(0, 0, 0); k.object.rotation.set(0, 0, 0); k.play('Idle', { fade: 0 });
  c.object.visible = false; c.shadow.visible = false; c.play('Idle', { fade: 0 });
  runner.placeHeroes(0); runner.updateCamera(0, true);
  runner.paused = false; runner.pausedDrawn = false;
  runner.draw();
  el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: red ? 120 : 220, easing: 'cubic-bezier(.83,0,.17,1)' }).finished.finally(() => el.remove());
}
