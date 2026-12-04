// Ядро раннера: игрок, физика, генерация трассы по seed, столкновения, бонусы, тренер, буст «Тарпан», камера.
// Мир бежит в −Z: игрок двигается по z = −d (d — пройденная дистанция). Колеи 0/1/2 → x = LANES[i].
import {
  WebGLRenderer, Scene, PerspectiveCamera, Vector3, Group, BufferGeometry, BufferAttribute, Points, PointsMaterial,
  AdditiveBlending, SRGBColorSpace, ACESFilmicToneMapping, MathUtils, Color, DirectionalLight,
  Mesh, PlaneGeometry, MeshBasicMaterial, CanvasTexture,
} from 'three';
import { World, LANES, LANE, STATIONS, FINISH_AT, GLOW } from './world.js';
import { layout, CONSISTS } from './consists.js';
import { rng } from './rng.js';
import { sfx, vibrate } from './audio.js';
import { Fxaa } from './post.js';

export const START_KG = 190;
export const MIN_KG = 90;
const G = 34;               // м/с²
const JUMP_V = 12.4;        // вершина ≈ 2,26 м, в воздухе ≈ 0,73 с
const SLIDE_T = 0.78;
const LANE_T = 0.16;
const AHEAD = 170;          // на сколько метров вперёд построена трасса
const ROOF = 3.57;          // крыши вагонов, по которым бегаем
const BOOST_T = 6.5;
const BOOST_K = 1.6;
const SHIELD_T = 12;

export const ITEMS = {
  water: { model: 'item_water', kg: -0.3, good: true, label: 'Вода' },
  broccoli: { model: 'item_broccoli', kg: -0.45, good: true, label: 'Броколі' },
  dumbbell: { model: 'item_dumbbell', kg: -1.0, good: true, label: 'Гантель' },
  soda: { model: 'item_soda', kg: 1.0, good: false, label: 'Газування' },
  hotdog: { model: 'item_hotdog', kg: 1.5, good: false, label: 'Хот-дог' },
  burger: { model: 'item_burger', kg: 2.0, good: false, label: 'Бургер' },
  shawarma: { model: 'item_shawarma', kg: 2.5, good: false, label: 'Шаурма' },
  sneakers: { model: 'item_sneakers', power: 'shield', label: 'Кросівки' },
  tarpan: { power: 'boost', label: '«Тарпан»' },
};

export const speedAt = (d) => 10.5 + 10.5 * (1 - Math.exp(-d / 1500));

const TRAIN_MODELS = ['tarpan_head', 'tarpan_car', 'elektrychka_head', 'elektrychka_car', 'loco_electric', 'loco_diesel', 'coach', 'boxcar', 'tank', 'flatcar'];
// составы для препятствий; roof — по крышам можно бежать (одна высота, без пантографов)
const RAKES = {
  coaches: { list: ['coach', 'coach', 'coach'], roof: true },
  boxes: { list: ['boxcar', 'boxcar', 'boxcar'], roof: true },
  mixedRoof: { list: ['coach', 'boxcar', 'coach'], roof: true },
  tarpan: { list: CONSISTS.tarpan, roof: false },
  er: { list: CONSISTS.er, roof: false },
  passenger: { list: CONSISTS.passenger, roof: false },
  freight: { list: CONSISTS.freight, roof: false },
  shunter: { list: ['loco_diesel', 'tank', 'tank'], roof: false },
  flats: { list: ['flatcar', 'flatcar'], roof: false, deck: 1.62 }, // на пакеты шпал можно запрыгнуть
  erShort: { list: ['elektrychka_head', { name: 'elektrychka_head', flip: true }], roof: false },
  locoPair: { list: ['loco_electric', 'loco_electric'], roof: false },
};

export class Runner {
  constructor({ canvas, park, items, heroes, reduced = false }) {
    this.reduced = reduced;
    this.park = park; this.items = items;
    this.listeners = {};
    // MSAA на HD 520 коштує ~10 % кадрів на 1440: на вбудованих Intel — лише коли пікселів мало; телефон з DPR 1,5 і так гладкий
    const aaQ = new URLSearchParams(location.search).get('aa');
    const aa = aaQ ? aaQ === '1' : devicePixelRatio < 1.5 && (!weakGpu() || innerWidth * innerHeight < 1.1e6);
    const r = this.renderer = new WebGLRenderer({ canvas, antialias: aa, powerPreference: 'high-performance', stencil: false });
    // без MSAA — FXAA-прохід (?fxaa=0 вимикає для замірів)
    this.fxaa = !aa && new URLSearchParams(location.search).get('fxaa') !== '0' ? new Fxaa(r) : null;
    this.dpr = Math.min(devicePixelRatio, 1.5);
    r.setPixelRatio(this.dpr);
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = ACESFilmicToneMapping; r.toneMappingExposure = 1.2;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(60, 1, 0.1, 500);
    this.world = new World(this.scene, park, { reduced });

    // пулы
    this.pools = {};
    const cap = { coach: 18, boxcar: 16, tank: 10, flatcar: 12, loco_diesel: 8, loco_electric: 8, elektrychka_head: 8, elektrychka_car: 8, tarpan_head: 6, tarpan_car: 8 };
    for (const n of TRAIN_MODELS) { this.pools[n] = park.instanced(n, cap[n]); this.scene.add(this.pools[n].object); }
    for (const [n, c] of [['ramp', 6], ['signal_dwarf', 14], ['catenary_low', 8]]) { this.pools[n] = park.instanced(n, c); this.scene.add(this.pools[n].object); }
    this.itemPools = {};
    for (const [k, v] of Object.entries(ITEMS)) {
      if (!v.model) continue;
      this.itemPools[k] = items.instanced(v.model, k === 'sneakers' ? 4 : 40);
      this.scene.add(this.itemPools[k].object);
    }
    // жетон «Тарпана»: мини-копия головного вагона
    this.itemPools.tarpan = park.instanced('tarpan_head', 3); this.scene.add(this.itemPools.tarpan.object);

    // ореолы под бонусами: зелёный — полезное, красный — шкідливе, жёлтый — сила
    const N = 140;
    this.haloPos = new Float32Array(N * 3); this.haloCol = new Float32Array(N * 3);
    const hg = new BufferGeometry();
    hg.setAttribute('position', new BufferAttribute(this.haloPos, 3)); hg.setAttribute('color', new BufferAttribute(this.haloCol, 3));
    this.halos = new Points(hg, new PointsMaterial({ map: GLOW, size: 2.3, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.75 }));
    this.halos.frustumCulled = false; this.scene.add(this.halos);

    // герои
    this.kirill = heroes.kirill; this.coach = heroes.coach;
    this.scene.add(this.kirill.object, this.kirill.shadow, this.coach.object, this.coach.shadow);

    // «Тарпан» для буста — обычные меши, один на игру
    this.boostTrain = new Group();
    const bl = layout(park, ['tarpan_head', 'tarpan_car']);
    for (const c of bl.cars) { const m = park.mesh(c.name); m.position.z = c.z; this.boostTrain.add(m); }
    this.boostTrain.rotation.y = Math.PI; this.boostTrain.visible = false;
    this.scene.add(this.boostTrain);

    // тренер наздоганяє: промінь його ліхтарика лягає на колію ззаду наперед, від Кирила тягнеться довга тінь
    this.beam = new Mesh(new PlaneGeometry(7, 24).rotateX(-Math.PI / 2).translate(0, 0, -12),
      new MeshBasicMaterial({ map: beamTexture(), color: 0xfff0c8, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0 }));
    this.longShadow = new Mesh(new PlaneGeometry(1.6, 7).rotateX(-Math.PI / 2).translate(0, 0, -3.2),
      new MeshBasicMaterial({ color: 0x000000, map: GLOW, transparent: true, depthWrite: false, opacity: 0 }));
    this.beam.visible = this.longShadow.visible = false; this.beamK = 0;
    this.scene.add(this.beam, this.longShadow);

    // мягкий свет в лицо для «портрета» на старте (в забеге гаснет)
    this.fill = new DirectionalLight(0xffe2b8, 0); this.scene.add(this.fill, this.fill.target);
    this.tmpV = new Vector3();
    this.shake = 0;
    this.frameTimes = []; this.lowFor = 0;
    this.resize();
  }

  on(type, fn) { (this.listeners[type] ||= []).push(fn); }
  emit(type, data) { (this.listeners[type] || []).forEach((f) => f(data)); }

  resize() {
    const w = this.renderer.domElement.clientWidth || innerWidth, h = this.renderer.domElement.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 66 : 58;   // портрет: шире по вертикали, чтобы влезли три колеи
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- состояние
  reset(seed) {
    this.seed = seed;
    for (const o of this.obstacles || []) this.freeObstacle(o);
    for (const p of this.pickups || []) this.freePickup(p);
    this.obstacles = []; this.pickups = [];
    this.gen = { rand: rng(seed), nextD: 60, spans: [], clearUntil: 0, lastPower: 0, n: 0 };
    this.p = { lane: 1, x: 0, y: 0, vy: 0, ground: true, slideT: 0, laneFrom: 1, laneT: 1, shieldT: 0, boostT: 0, invulnT: 0, coyote: 0, airSlide: false };
    this.d = 0; this.kg = START_KG; this.shownKg = START_KG; this.time = 0;
    this.coachGap = 9; this.state = 'idle'; this.stationNext = 1; this.paused = false; this.shoutT = 0; this.clackD = 0;
    this.endSent = false; this.endT = 0; this.shake = 0; this.coachX = 0; this.speed = 0;
    this.stats = { good: 0, bad: 0, burgers: 0, junk: 0, bumps: 0, powers: 0 };
    this.world.goTo(0, true);
    this.world.station(0, this.park);
    this.boostTrain.visible = false;
    this.kirill.setWeight(START_KG); this.kirill.play('Idle', { fade: 0 });
    this.coach.play('Idle', { fade: 0 }); this.coach.object.visible = false;
    this.spawnUntil(AHEAD);
    this.placeHeroes(0);
    this.updateCamera(0, true);
    this.emit('weight', { kg: this.kg, delta: 0 });
    this.emit('progress', { d: 0 });
  }

  /** Короткое вступление: свисток тренера, Кирилл срывается с места. */
  start() {
    if (this.state !== 'idle') return;
    this.state = 'intro'; this.introT = 0;
    this.coach.object.visible = true; this.coach.play('Run');
    this.coachGap = 16;
    sfx.whistle();
    this.emit('shout', { text: 'КИРИЛЕ!!!' });
  }

  get result() {
    return {
      seed: this.seed, kg: Math.max(0, Math.round((START_KG - this.kg) * 10) / 10), weight: Math.round(this.kg * 10) / 10,
      distance: Math.round(this.d), durationMs: Math.round(this.time * 1000), station: this.stationReached(), stats: { ...this.stats },
    };
  }
  stationReached() { let i = 0; STATIONS.forEach((s, k) => { if (this.d >= s.at) i = k; }); return i; }

  pause(v) { if (this.paused === v) return; this.paused = v; this.emit('pause', v); }

  // ---------------------------------------------------------------- управление
  action(a) {
    if (a === 'pause') { if (this.state === 'run') this.pause(!this.paused); return; }
    if (this.state !== 'run' || this.paused) return;
    const p = this.p;
    if (a === 'left' || a === 'right') {
      const to = p.lane + (a === 'left' ? -1 : 1);
      if (to < 0 || to > 2) { this.bump(a === 'left' ? -1 : 1, true); return; }
      if (p.boostT <= 0 && this.blocked(to)) { this.bump(a === 'left' ? -1 : 1); return; }
      p.laneFrom = p.lane; p.lane = to; p.laneT = 0;
      if (p.ground && p.slideT <= 0 && p.boostT <= 0) this.kirill.play(a === 'left' ? 'StrafeL' : 'StrafeR', { fade: 0.06, timeScale: 1.1 });
      sfx.lane();
    } else if (a === 'jump') {
      if (p.boostT > 0) return;
      if (p.ground || p.coyote > 0) {
        p.vy = JUMP_V; p.ground = false; p.coyote = 0; p.slideT = 0; p.airSlide = false;
        this.kirill.play('Jump', { fade: 0.06, timeScale: 1.43 / 0.95 });
        sfx.jump();
      }
    } else if (a === 'slide') {
      if (p.boostT > 0) return;
      if (p.ground) { this.startSlide(); }
      else { p.vy = Math.min(p.vy, -20); p.airSlide = true; } // в воздухе — резко вниз и подкат при касании
    }
  }

  startSlide() {
    this.p.slideT = SLIDE_T; this.p.airSlide = false;
    this.kirill.play('Slide', { fade: 0.06, timeScale: 1.3 / (SLIDE_T + 0.12) });
    sfx.slide();
  }

  /** Есть ли в колее препятствие на уровне игрока прямо сейчас (для бокового удара). */
  blocked(lane) {
    const d = this.d, p = this.p;
    for (const o of this.obstacles) {
      if (o.lane !== lane || o.kind === 'ramp' || d + 0.4 < o.dNear || d - 0.4 > o.dFar) continue;
      if (o.kind === 'catenary') { if (p.slideT <= 0) return true; continue; }
      if (o.kind === 'train' && !o.runnable) return true; // на крышу с пантографами/бочкой сбоку не шагнуть
      if (p.y < this.topAt(o, d) - 0.45) return true;
    }
    return false;
  }

  bump(dir, wall = false) {
    const p = this.p;
    if (p.invulnT > 0) return;
    this.coachGap -= wall ? 3 : 9; this.stats.bumps++;
    p.invulnT = 0.5; this.shake = 0.35;
    this.kirill.play(dir < 0 ? 'StrafeR' : 'StrafeL', { fade: 0.05, timeScale: 1.4 }); // качнуло назад
    sfx.bump(); vibrate(40);
    this.emit('bump', { dir });
    if (this.coachGap <= 1.2) this.caught('coach');
  }

  // ---------------------------------------------------------------- генерация
  spawnUntil(limit) {
    let guard = 0;
    while (this.gen.nextD < limit && guard++ < 20) this.spawnPattern();
  }

  spawnPattern() {
    const g = this.gen, r = g.rand, d = g.nextD;
    const t = MathUtils.clamp(d / FINISH_AT, 0, 1);
    g.n++;
    if (d > FINISH_AT - 60) { // финишная прямая к «Новому життю» — только полезное
      this.line(1, d, 6, 'water'); g.nextD = Infinity; return;
    }
    const st = STATIONS.find((s) => s.at > 0 && d > s.at - 90 && d < s.at + 45);
    if (st) { // станция — передышка и угощение
      this.line(1, st.at - 70, 6, 'broccoli'); this.line(r.int(2) ? 0 : 2, st.at - 40, 4, 'water');
      g.nextD = st.at + 50; return;
    }
    const W = [
      ['single', 3], ['dwarf', 2], ['roof', t > 0.02 ? 1.8 : 0], ['double', t > 0.06 ? 2.2 : 0], ['catenary', t > 0.05 ? 1.6 : 0],
      ['oncoming', t > 0.1 ? 2.2 : 0], ['flat', t > 0.08 ? 1.3 : 0], ['combo', t > 0.32 ? 2.6 + 2 * t : 0], ['wall', t > 0.5 ? 1.4 : 0],
    ];
    let sum = W.reduce((s, w) => s + w[1], 0), x = r() * sum, kind = 'single';
    for (const [k, w] of W) { if ((x -= w) < 0) { kind = k; break; } }
    const len = this[`pat_${kind}`](d, r, t);
    // бонусы-силы: кроссовки и «Тарпан», не чаще чем раз в ~450 м
    if (d - g.lastPower > 450 && r.chance(0.35)) {
      g.lastPower = d;
      const lane = r.int(3);
      this.pickup(r.chance(d > 500 ? 0.5 : 0) ? 'tarpan' : 'sneakers', lane, d + len + 6, 0.9);
    }
    const v = speedAt(d);
    g.nextD = d + len + v * MathUtils.lerp(1.4, 0.82, t) + 5;
  }

  // Занятость колей составами (детерминированно, не зависит от действий игрока): узоры выбирают колеи так,
  // чтобы всегда оставался проход, а встречный поезд никогда не шёл по единственной свободной колее.
  occupied(lane, a, b) { return this.gen.spans.some((s) => s.lane === lane && s.a < b && s.b > a); }
  freeLanes(a, b) { return [0, 1, 2].filter((l) => !this.occupied(l, a, b)); }
  // Сбоку в колею не войти, если там стоит состав (в т.ч. «крыша»: на неё попадают только по рампе с начала).
  lateralBlocked(lane, x) { return this.gen.spans.some((s) => s.lane === lane && x > s.a + (s.pass ? 1.5 : -1) && x < s.b + 1); }
  // Вдоль колеи пройти можно, если нет глухого состава (крыша с рампой и платформа — проходимы).
  alongBlocked(lane, a, b) { return this.gen.spans.some((s) => !s.pass && s.lane === lane && s.a < b && s.b > a); }
  /** Не загоняем в ловушку: где бы игрок ни был за W метров до состава, у него есть колея, по которой можно пройти дальше. */
  safeToBlock(lane, dNear) {
    const p0 = dNear - Math.max(16, speedAt(dNear) * 0.9);
    const before = [0, 1, 2].map((l) => !this.lateralBlocked(l, p0));
    const after = [0, 1, 2].map((l) => l !== lane && !this.alongBlocked(l, p0, dNear + 4));
    if (!before.some(Boolean)) return false;
    for (let i = 0; i < 3;) {
      if (!before[i]) { i++; continue; }
      let ok = false;
      while (i < 3 && before[i]) { ok ||= after[i]; i++; }
      if (!ok) return false;
    }
    return true;
  }

  // Узоры. Каждый возвращает длину занятого участка (м).
  pat_single(d, r, t) {
    const rake = r.pick(['er', 'passenger', 'freight', 'tarpan', 'erShort', 'shunter']);
    const len = layout(this.park, RAKES[rake].list).length;
    const lanes = this.freeLanes(d - 2, d + len + 2);
    const lane = r.pick([0, 1, 2]);
    if (lanes.length < 2 || !lanes.includes(lane)) return this.pat_dwarf(d, r, t);
    this.train(rake, lane, d);
    const rest = lanes.filter((l) => l !== lane);
    this.goodLine(rest[r.int(rest.length)], d + 4, 5, r, t);
    return Math.min(len, 22);
  }

  pat_double(d, r, t) {
    const lanes = this.freeLanes(d - 2, d + 70);
    const keep = r.pick([0, 1, 2]);
    if (lanes.length < 2 || !lanes.includes(keep)) return this.pat_single(d, r, t);
    let len = 0;
    for (const lane of lanes) if (lane !== keep) len = Math.max(len, this.train(r.pick(['er', 'passenger', 'freight', 'locoPair', 'shunter']), lane, d + r.int(3) * 2));
    // соблазн: иногда в свободной колее лежит шкідливе
    if (r.chance(0.25 + 0.3 * t)) { this.goodLine(keep, d - 6, 2, r, t); this.pickup(r.pick(['burger', 'hotdog', 'soda', 'shawarma']), keep, d + 8, 0.6); this.goodLine(keep, d + 14, 3, r, t); }
    else this.goodLine(keep, d, 6, r, t);
    return Math.min(len, 30);
  }

  pat_roof(d, r, t) {
    const rake = r.pick(['coaches', 'boxes', 'mixedRoof']);
    const len = layout(this.park, RAKES[rake].list).length;
    const lanes = this.freeLanes(d - 20, d + len + 2);
    const lane = r.pick([0, 1, 2]);
    if (!lanes.includes(lane)) return this.pat_dwarf(d, r, t);
    this.ramp(lane, d);
    this.train(rake, lane, d + 0.4);
    // на крыше — гантели и вода: награда за смелость
    for (let i = 0; i < 6; i++) this.pickup(i % 3 === 1 ? 'dumbbell' : 'water', lane, d + 6 + i * 6, ROOF + 0.7);
    if (t > 0.15 && r.chance(0.6)) {
      const others = this.freeLanes(d + 8, d + 80).filter((l) => l !== lane);
      if (others.length === 2) this.train(r.pick(['freight', 'er']), others[r.int(2)], d + 10); // одна колея всё равно свободна
    }
    return 18;
  }

  pat_dwarf(d, r, t) {
    // не сразу за концом состава в той же колее: с крыши надо успеть приземлиться
    const lanes = (r.chance(0.35 + t * 0.4) ? [0, 1, 2].filter(() => r.chance(0.7)) : [r.int(3)]).filter((l) => !this.occupied(l, d - 16, d + 4));
    for (const l of lanes) {
      this.signal(l, d);
      // дуга над светофором — собрать можно только в прыжке
      for (let i = -2; i <= 2; i++) this.pickup(r.chance(0.15 * t) ? 'soda' : 'water', l, d + i * 2.4, 0.9 + (1.6 - i * i * 0.32));
    }
    return 6;
  }

  pat_catenary(d, r, t) {
    const all = r.chance(0.3 + 0.4 * t);
    const lanes = (all ? [0, 1, 2] : [r.int(3)]).filter((l) => !this.occupied(l, d - 16, d + 3));
    for (const l of lanes) this.lowBeam(l, d);
    if (all) this.pickup('broccoli', r.int(3), d, 0.5);
    else if (lanes.length) { const f = (lanes[0] + 1) % 3; this.goodLine(f, d - 4, 4, r, t); }
    return 4;
  }

  pat_oncoming(d, r, t) {
    // встречный идёт к игроку через участок [d − AHEAD, d + 100]: его колея пуста, а из двух других
    // хотя бы одна свободна целиком — увернуться можно всегда
    const a = d - AHEAD - 10, b = d + 110;
    const lanes = [0, 1, 2].filter((l) => !this.occupied(l, a, b) && [0, 1, 2].some((o) => o !== l && !this.occupied(o, a, b)));
    const pickL = r.int(3);
    if (!lanes.length) return this.pat_dwarf(d, r, t);
    const lane = lanes.includes(pickL) ? pickL : lanes[0];
    const rake = r.pick(['er', 'tarpan', 'passenger', 'freight', 'erShort']);
    this.train(rake, lane, d + 40, MathUtils.lerp(7, 13, t) + r.range(0, 2));
    const rest = [0, 1, 2].filter((l) => l !== lane && !this.occupied(l, d - 4, d + 20));
    if (rest.length) this.goodLine(rest[r.int(rest.length)], d, 5, r, t);
    return 10;
  }

  pat_flat(d, r, t) {
    const len = layout(this.park, RAKES.flats.list).length;
    const lanes = this.freeLanes(d - 2, d + len + 2);
    const lane = r.pick([0, 1, 2]);
    if (!lanes.includes(lane)) return this.pat_dwarf(d, r, t);
    this.train('flats', lane, d);
    for (let i = 0; i < 5; i++) this.pickup('broccoli', lane, d + 3 + i * 4, 2.3, true);
    const others = lanes.filter((l) => l !== lane);
    if (others.length === 2 && r.chance(0.5)) this.train(r.pick(['er', 'freight']), others[r.int(2)], d + 4);
    return 16;
  }

  pat_combo(d, r, t) {
    // две колеи закрыты составами, в третьей — низкая балка или светофор
    const lanes = this.freeLanes(d - 2, d + 70);
    const keep = r.pick([0, 1, 2]);
    if (!lanes.includes(keep)) return this.pat_single(d, r, t);
    for (const l of lanes) if (l !== keep) this.train(r.pick(['freight', 'passenger', 'er', 'tarpan']), l, d);
    if (r.chance(0.5)) this.lowBeam(keep, d + 8); else this.signal(keep, d + 8);
    this.goodLine(keep, d + 14, 4, r, t);
    return 26;
  }

  pat_wall(d, r, t) {
    // все три колеи заняты, в одной — рампа на крышу: единственный путь — наверх
    const up = r.int(3);
    const rakeUp = r.pick(['coaches', 'boxes']);
    if (this.freeLanes(d - 20, d + 60).length < 3) return this.pat_roof(d, r, t);
    for (const l of [0, 1, 2]) {
      if (l === up) { this.ramp(l, d); this.train(rakeUp, l, d + 0.4); }
      else this.train(r.pick(['freight', 'passenger', 'shunter']), l, d + 7);
    }
    for (let i = 0; i < 5; i++) this.pickup(i === 2 ? 'dumbbell' : 'water', up, d + 8 + i * 5, ROOF + 0.7);
    return 34;
  }

  goodLine(lane, d, n, r, t) {
    const junk = 0.1 + 0.22 * t;
    const k = r.chance(0.5) ? 'water' : 'broccoli';
    for (let i = 0; i < n; i++) {
      const bad = r.chance(junk);
      this.pickup(bad ? r.pick(['burger', 'hotdog', 'soda', 'shawarma']) : (i === n - 1 && r.chance(0.3) ? 'dumbbell' : k), lane, d + i * 2.6, 0.6);
    }
  }
  line(lane, d, n, k) { for (let i = 0; i < n; i++) this.pickup(k, lane, d + i * 2.6, 0.6); }

  // ---------------------------------------------------------------- объекты
  cleared(d) { return d < this.gen.clearUntil; }

  train(rakeName, lane, dNear, speed = 0) {
    const rake = RAKES[rakeName];
    const L = layout(this.park, rake.list);
    if (this.occupied(lane, dNear - (speed ? 2 : 18), dNear + L.length + 2)) return 0; // с крыши надо успеть спрыгнуть и уйти
    const pass = rake.roof || !!rake.deck; // на крыши — по рампе, на платформы — прыжком: колею не закрывают
    if (!speed && !pass && !this.safeToBlock(lane, dNear)) return 0;
    this.gen.spans.push({ lane, a: dNear, b: dNear + L.length, pass });
    if (this.gen.spans.length > 40) this.gen.spans = this.gen.spans.filter((s) => s.b > dNear - AHEAD - 200);
    if (this.cleared(dNear - (speed ? 220 : 0))) return L.length; // встречные тоже не лезут под буст
    const slots = [];
    let top = 0;
    const roofOk = rake.roof || !!rake.deck;
    for (const c of L.cars) {
      const idx = this.pools[c.name].take();
      if (idx === null) { slots.forEach((s) => this.pools[s.name].release(s.idx)); return L.length; } // пул кончился — пропускаем
      slots.push({ name: c.name, idx, dz: -c.z, flip: c.flip });
      top = Math.max(top, this.park.models[c.name].extras.height);
    }
    const o = { kind: 'train', lane, dNear, dFar: dNear + L.length, len: L.length, top: rake.deck || (rake.roof ? ROOF : top), runnable: roofOk, slots, speed, hit: false };
    this.obstacles.push(o); this.placeObstacle(o);
    return L.length;
  }

  ramp(lane, dFar) {
    if (this.cleared(dFar)) return;
    const idx = this.pools.ramp.take(); if (idx === null) return;
    const o = { kind: 'ramp', lane, dNear: dFar - 7, dFar: dFar + 0.4, runnable: true, slots: [{ name: 'ramp', idx, dz: 3.5 }], speed: 0 };
    this.obstacles.push(o); this.placeObstacle(o);
  }

  signal(lane, d) {
    if (this.cleared(d)) return;
    const idx = this.pools.signal_dwarf.take(); if (idx === null) return;
    const o = { kind: 'signal', lane, dNear: d - 0.35, dFar: d + 0.35, top: 1.06, runnable: false, slots: [{ name: 'signal_dwarf', idx, dz: 0.35 }], speed: 0, hit: false };
    this.obstacles.push(o); this.placeObstacle(o);
  }

  lowBeam(lane, d) {
    if (this.cleared(d)) return;
    const idx = this.pools.catenary_low.take(); if (idx === null) return;
    const o = { kind: 'catenary', lane, dNear: d - 0.2, dFar: d + 0.2, top: 9, runnable: false, slots: [{ name: 'catenary_low', idx, dz: 0.2 }], speed: 0, hit: false };
    this.obstacles.push(o); this.placeObstacle(o);
  }

  placeObstacle(o) {
    const x = LANES[o.lane];
    for (const s of o.slots) this.pools[s.name].set(s.idx, x, 0, -(o.dNear + s.dz), s.flip ? Math.PI : 0);
  }
  freeObstacle(o) { for (const s of o.slots) this.pools[s.name].release(s.idx); }

  pickup(kind, lane, d, y, onTop = false) {
    if (!onTop && y < ROOF - 0.5 && this.gen.spans.some((s) => s.lane === lane && d > s.a - 1 && d < s.b + 1)) return; // не внутри вагона
    const pool = this.itemPools[kind];
    const idx = pool.take(); if (idx === null) return;
    const it = ITEMS[kind];
    const p = { kind, lane, d, y, idx, taken: false, spin: (d * 1.7) % 6.28, good: !!it.good, power: it.power };
    this.pickups.push(p);
  }
  freePickup(p) { this.itemPools[p.kind].release(p.idx); }

  topAt(o, d) {
    if (o.kind === 'ramp') return ROOF * MathUtils.clamp((d - o.dNear) / 7, 0, 1);
    return o.top;
  }

  groundAt(lane, d, y) {
    let g = 0;
    for (const o of this.obstacles) {
      if (o.lane !== lane || !o.runnable || d < o.dNear - 0.3 || d > o.dFar + 0.3) continue;
      const top = this.topAt(o, d);
      if ((top <= y + 0.65 || o.kind === 'ramp') && top > g) g = top; // на рампу можно заскочить и сбоку
    }
    return g;
  }

  // ---------------------------------------------------------------- кадр
  frame(dt, render = true) { // render=false — быстрый прогон без отрисовки (автотест проходимости трасс)
    dt = Math.min(dt, 1 / 20);
    if (!this.paused) {
      if (this.state === 'intro') this.updateIntro(dt);
      else if (this.state === 'run') this.updateRun(dt);
      else if (this.state === 'dead' || this.state === 'finish') this.updateEnd(dt);
      this.kirill.update(dt); this.coach.update(dt); this.coach.updateProps?.();
      this.animatePickups(dt);
      this.world.update(dt, -this.d, this.camera);
      this.updateCamera(dt);
    }
    if (!render) return;
    // на паузе и под экраном результата (через 2,5 с после конца) — один кадр и тишина: батарея и вентилятор
    const still = this.paused || (this.endSent && this.endT > 2.5);
    if (!still || !this.pausedDrawn) this.draw();
    this.pausedDrawn = still;
    this.adaptQuality(dt);
  }

  updateIntro(dt) {
    this.introT += dt;
    if (this.introT > 0.35 && this.kirill.current !== this.kirill.actions.Run) this.kirill.play('Run', { fade: 0.25 });
    if (this.introT > 0.35) this.d += speedAt(0) * Math.min(1, (this.introT - 0.35) / 0.7) * dt; // разгон с места
    this.coachGap = MathUtils.lerp(16, 10, Math.min(1, this.introT / 1.2));
    this.placeHeroes(dt);
    if (this.introT > 1.05) { this.state = 'run'; this.emit('run'); }
  }

  updateRun(dt) {
    const p = this.p;
    const boost = p.boostT > 0;
    const v = speedAt(this.d) * (boost ? BOOST_K : 1);
    this.speed = v;
    this.time += dt;
    this.d += v * dt;
    // поезда навстречу
    for (const o of this.obstacles) if (o.speed) { o.dNear -= o.speed * dt; o.dFar -= o.speed * dt; this.placeObstacle(o); }
    // колея
    if (p.laneT < 1) p.laneT = Math.min(1, p.laneT + dt / LANE_T);
    const e = 1 - (1 - p.laneT) ** 3;
    p.x = MathUtils.lerp(LANES[p.laneFrom], LANES[p.lane], e);
    // вертикаль
    const lane = p.lane;
    let ground = boost ? ROOF : this.groundAt(lane, this.d, p.y);
    if (!p.ground) { p.vy -= G * dt; p.y += p.vy * dt; }
    if (p.y <= ground) {
      const wasAir = !p.ground;
      p.y = ground; p.vy = 0; p.ground = true;
      if (wasAir) {
        if (p.airSlide) this.startSlide();
        else if (p.boostT <= 0) this.kirill.play(v > 17.5 ? 'Sprint' : 'Run', { fade: 0.14 });
      }
    } else if (p.ground && p.y > ground + 0.05) { p.ground = false; p.vy = 0; p.coyote = 0.1; }
    if (p.coyote > 0) p.coyote -= dt;
    if (p.slideT > 0) { p.slideT -= dt; if (p.slideT <= 0) this.kirill.play(v > 17.5 ? 'Sprint' : 'Run', { fade: 0.18 }); }
    // смена бега на спринт
    const k = this.kirill;
    if (p.ground && p.slideT <= 0 && !boost && (k.current === k.actions.Run || k.current === k.actions.Sprint)) {
      k.play(v > 17.5 ? 'Sprint' : 'Run', { restart: false, fade: 0.3 });
      if (k.current) k.current.timeScale = MathUtils.clamp(v / (v > 17.5 ? 19 : 12.5), 0.85, 1.25);
    }
    if (p.ground && (k.current === k.actions.StrafeL || k.current === k.actions.StrafeR) && !k.current.isRunning()) k.play(v > 17.5 ? 'Sprint' : 'Run', { fade: 0.12 });
    if (p.invulnT > 0) p.invulnT -= dt;
    if (p.shieldT > 0) { p.shieldT -= dt; this.emit('power', { kind: 'shield', left: p.shieldT / SHIELD_T }); }
    if (boost) {
      p.boostT -= dt; this.emit('power', { kind: 'boost', left: p.boostT / BOOST_T });
      if (p.boostT <= 0) this.endBoost();
    }

    this.collide();
    this.collect();

    // вес: бег сжигает понемногу, «Тарпан» — вдвое быстрее (вітер у лице)
    this.addKg(-v * dt * 0.0085 * (boost ? 1.6 : 1), false);
    // тренер: отстаёт, пока бежишь чисто
    this.coachGap = Math.min(28, this.coachGap + dt * (boost ? 6 : 1.15));
    this.emit('coach', { gap: this.coachGap });
    if (this.coachGap < 7 && (this.shoutT -= dt) <= 0) { this.shoutT = 3.2; sfx.whistle(); this.emit('shout', { text: r3(['КИРИЛЕ!!!', 'СТІЙ!', 'ПОВЕРНИСЬ!', 'ДЕ МІЙ ХОТ-ДОГ?!']) }); }

    // станции
    const next = STATIONS[this.stationNext];
    if (next) {
      if (this.world.stationIdx !== this.stationNext && this.d > next.at - 230) this.world.station(this.stationNext, this.park);
      if (this.d >= next.at) {
        this.world.goTo(this.stationNext); sfx.chime();
        this.emit('station', { idx: this.stationNext, name: next.name });
        this.stationNext++;
      }
    }
    this.emit('progress', { d: this.d });
    // стук колёс — от поездов вокруг; чаще с ростом скорости
    this.clackD += v * dt; if (this.clackD > 25) { this.clackD = 0; sfx.clack(); }
    sfx.rumble(Math.min(1, v / 26));

    this.spawnUntil(this.d + AHEAD);
    this.recycle();
    this.placeHeroes(dt);
    if (this.d >= FINISH_AT) this.finish();
  }

  collide() {
    const p = this.p, d = this.d;
    if (p.boostT > 0) return;
    const nearX = Math.abs(p.x - LANES[p.lane]) < 1.25;
    for (const o of this.obstacles) {
      if (o.hit || o.kind === 'ramp') continue;
      if (o.lane !== p.lane || !nearX) continue;
      if (d + 0.35 < o.dNear || d - 0.35 > o.dFar) continue;
      if (o.kind === 'catenary') { if (p.slideT > 0) continue; }
      else if (p.y >= this.topAt(o, d) - 0.45) continue;
      this.hit(o);
      if (this.state !== 'run') return;
    }
  }

  hit(o) {
    const p = this.p;
    if (p.invulnT > 0) { o.hit = true; return; }
    if (p.shieldT > 0) {
      p.shieldT = 0; o.hit = true; p.invulnT = 1.2; this.shake = 0.4;
      sfx.bump(); vibrate([30, 30, 30]);
      this.emit('power', { kind: 'shield', left: 0 }); this.emit('saved', {});
      return;
    }
    o.hit = true;
    this.crash(o);
  }

  collect() {
    const p = this.p, d = this.d;
    const magnet = p.boostT > 0;
    for (const it of this.pickups) {
      if (it.taken) continue;
      const dz = it.d - d;
      if (dz > 1.2 || dz < -1.0) continue;
      const dx = Math.abs(LANES[it.lane] - p.x);
      const top = p.y + (p.slideT > 0 ? 0.9 : 1.8);
      if (!magnet && (dx > 1.3 || it.y + 0.4 < p.y - 0.2 || it.y > top + 0.35)) continue;
      it.taken = true; this.take(it);
    }
  }

  take(it) {
    const def = ITEMS[it.kind];
    this.freePickup(it);
    if (def.power === 'shield') {
      this.p.shieldT = SHIELD_T; this.stats.powers++; sfx.power(); vibrate([15, 30, 15]);
      this.emit('popup', { text: 'Кросівки!', kind: 'power' });
    } else if (def.power === 'boost') {
      this.startBoost();
    } else {
      this.addKg(def.kg, true);
      if (def.good) { this.stats.good++; sfx.good(); vibrate(12); }
      else {
        this.stats.bad++; this.stats.junk++; if (it.kind === 'burger') this.stats.burgers++;
        this.coachGap -= 4; sfx.bad(); vibrate(35);
        if (this.coachGap <= 1.2) this.caught('coach');
      }
      this.emit('popup', { text: fmtDelta(def.kg), kg: def.kg, kind: def.good ? 'good' : 'bad', label: def.label });
    }
  }

  addKg(delta, visible) {
    const before = this.kg;
    this.kg = MathUtils.clamp(this.kg + delta, MIN_KG, 250);
    if (visible || Math.floor(before * 10) !== Math.floor(this.kg * 10)) this.emit('weight', { kg: this.kg, delta: visible ? delta : 0 });
  }

  startBoost() {
    const p = this.p;
    p.boostT = BOOST_T; p.slideT = 0; this.stats.powers++;
    p.vy = 9; p.ground = false; // запрыгивает на крышу
    // зелёная волна: путь впереди расчищен на весь буст
    const range = speedAt(this.d) * BOOST_K * BOOST_T + 30;
    this.gen.clearUntil = this.d + range;
    this.obstacles = this.obstacles.filter((o) => {
      if (o.dNear < this.d + range && o.dFar > this.d - 2) { this.freeObstacle(o); return false; }
      return true;
    });
    this.boostTrain.visible = true; this.boostIn = 0;
    this.kirill.play('Celebrate', { fade: 0.2 });
    sfx.horn(); vibrate([20, 40, 60]);
    this.emit('boost', { on: true });
    this.emit('popup', { text: '«Тарпан»!', kind: 'power' });
  }

  endBoost() {
    const p = this.p;
    p.boostT = 0; p.vy = 7; p.ground = false; p.invulnT = 0.8;
    this.kirill.play('Jump', { fade: 0.1, timeScale: 1.6 });
    this.boostOut = 0;
    this.emit('boost', { on: false });
    this.emit('power', { kind: 'boost', left: 0 });
  }

  recycle() {
    const d = this.d;
    this.obstacles = this.obstacles.filter((o) => {
      if (o.dFar < d - 20) { this.freeObstacle(o); return false; }
      return true;
    });
    this.pickups = this.pickups.filter((p) => {
      if (p.taken) return false;
      if (p.d < d - 6) { this.freePickup(p); return false; }
      return true;
    });
  }

  animatePickups(dt) {
    let n = 0;
    const tm = performance.now() / 1000;
    for (const p of this.pickups) {
      p.spin += dt * 2.4;
      const bob = Math.sin(tm * 3 + p.d) * 0.12;
      const x = LANES[p.lane], z = -p.d;
      if (p.kind === 'tarpan') this.itemPools.tarpan.set(p.idx, x, p.y + bob, z, p.spin, 0.085);
      else this.itemPools[p.kind].set(p.idx, x, p.y + bob, z, p.spin, p.kind === 'sneakers' ? 1.25 : 1.15);
      if (n < 140 && p.d - this.d < 90) {
        const hp = this.haloPos; hp[n * 3] = x; hp[n * 3 + 1] = p.y + 0.35; hp[n * 3 + 2] = z;
        const c = p.power ? HALO.power : p.good ? HALO.good : HALO.bad;
        this.haloCol.set(c, n * 3); n++;
      }
    }
    const g = this.halos.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.setDrawRange(0, n);
  }

  placeHeroes(dt) {
    const p = this.p, k = this.kirill;
    k.object.position.set(p.x, p.y, -this.d);
    // наклон в сторону смены колеи
    const lean = p.laneT < 1 ? (LANES[p.lane] - LANES[p.laneFrom]) / LANE * Math.sin(p.laneT * Math.PI) * -0.12 : 0;
    k.object.rotation.z = lean;
    k.shadow.position.set(p.x, this.shadowY(p) + 0.02, -this.d);
    const sh = MathUtils.clamp(1 - (p.y - this.shadowY(p)) / 4, 0.3, 1); k.shadow.scale.setScalar(sh * (0.8 + (this.shownKg - 90) / 250));
    // вес на теле догоняет цифру плавно
    this.shownKg += (this.kg - this.shownKg) * Math.min(1, dt * 3);
    k.setWeight(this.shownKg);
    // мигание неуязвимости
    k.object.visible = !(p.invulnT > 0 && p.shieldT <= 0 && this.state === 'run' && Math.floor(p.invulnT * 14) % 2 === 0);
    // «Тарпан» под ногами во время буста
    if (this.boostTrain.visible) {
      if (p.boostT > 0) {
        this.boostIn = Math.min(1, (this.boostIn || 0) + dt * 2.2);
        const e = 1 - (1 - this.boostIn) ** 3;
        // Кирилл — на крыше второго вагона: впереди виден весь «Тарпан» с носом, пантограф не лезет в камеру
        this.boostTrain.position.set(p.x, 0, -this.d - 22 + (1 - e) * 40); // догоняет сзади
      } else {
        this.boostOut += dt;
        this.boostTrain.position.z -= (speedAt(this.d) + 12 * this.boostOut) * dt;
        this.boostTrain.position.x = MathUtils.lerp(this.boostTrain.position.x, LANES[p.lane === 1 ? 2 : 1], dt * 2);
        if (this.boostOut > 3) this.boostTrain.visible = false;
      }
    }
    // тренер
    const c = this.coach;
    const show = this.coachGap < 17 || this.state === 'dead';
    c.object.visible = show && this.state !== 'idle';
    if (show) {
      const tx = this.coachX ?? p.x;
      this.coachX = MathUtils.lerp(tx, p.x, Math.min(1, dt * 2.5));
      c.object.position.set(this.coachX, this.state === 'dead' ? 0 : Math.max(0, p.y * 0.0), -this.d + Math.max(0.9, this.coachGap));
      c.shadow.position.set(this.coachX, 0.02, c.object.position.z);
      c.shadow.visible = c.object.visible;
    } else c.shadow.visible = false;
    // ліхтарик тренера: з 15 м — ледь, з 5 м — яскраво; у бусті Кирило на даху, промінь лишається внизу
    const near = this.state === 'run' || this.state === 'dead' ? MathUtils.clamp((15 - this.coachGap) / 10, 0, 1) : 0;
    this.beamK += (near - this.beamK) * Math.min(1, dt * 3);
    const bk = this.beamK, on = bk > 0.02;
    this.beam.visible = this.longShadow.visible = on;
    if (on) {
      const t = performance.now() / 1000;
      this.beam.position.set(this.coachX ?? p.x, 0.04, -this.d + Math.max(0.9, this.coachGap));
      this.beam.rotation.y = this.reduced ? 0 : Math.sin(t * 2.3) * 0.09 + Math.sin(t * 5.1) * 0.02; // хитається в руці на бігу
      this.beam.material.opacity = bk * 0.6;
      const sy = this.shadowY(p);
      this.longShadow.position.set(p.x + this.beam.rotation.y * -2, sy + 0.05, -this.d - 0.2);
      this.longShadow.scale.set(1, 1, 0.6 + bk * 0.7);
      this.longShadow.material.opacity = bk * 0.85 * MathUtils.clamp(1 - (p.y - sy) / 3, 0.2, 1);
    }
  }

  shadowY(p) { return p.boostT > 0 ? ROOF : this.groundAt(p.lane, this.d, p.y); }

  updateCamera(dt, snap = false) {
    const p = this.p, cam = this.camera;
    const boost = p.boostT > 0 ? 1 : 0;
    this.camBoost = MathUtils.lerp(this.camBoost || 0, boost, snap ? 1 : Math.min(1, dt * 2));
    const portrait = cam.aspect < 0.8;
    // камера над рівнем дахів (3,57) і майже за спиною: сусідній состав читається дахом, вікнами й торцем, а не сірою стіною
    const back = (portrait ? 8.8 : 8.6) + this.camBoost * 2.5;
    const up = (portrait ? 5.0 : 4.9) + this.camBoost * 1.6;
    const ty = p.y * 0.75;
    this.camY = snap ? ty : MathUtils.lerp(this.camY ?? ty, ty, Math.min(1, dt * 5));
    const tx = p.x * 0.8;
    this.camX = snap ? tx : MathUtils.lerp(this.camX ?? tx, tx, Math.min(1, dt * 7));
    cam.position.set(this.camX, this.camY + up, -this.d + back);
    let lx = p.x * 0.6, ly = this.camY + (portrait ? 0.9 : 1.2), lz = -this.d - 12;
    // на старте — «портрет»: камера спереди, Кирилл над билетом; по «Біжимо» облетает за спину
    const k = this.state === 'idle' ? 0 : this.state === 'intro' && !this.reduced ? easeInOut(Math.min(1, this.introT / 1.05)) : 1;
    this.fill.intensity = (1 - k) * 1.8;
    this.fill.position.set(1.5, 3.2, -this.d - 7); this.fill.target.position.set(0, 1.2, -this.d);
    if (k < 1) {
      const hx = portrait ? 0.9 : -1.0, hy = portrait ? 2.3 : 2.5, hz = -this.d - (portrait ? 6.2 : 7.6);
      const tx2 = portrait ? 0.2 : -2.9, ty2 = portrait ? -0.7 : 1.35, tz2 = -this.d;
      cam.position.set(MathUtils.lerp(hx, cam.position.x, k), MathUtils.lerp(hy, cam.position.y, k), MathUtils.lerp(hz, cam.position.z, k));
      // при облёте камера проходит сбоку от Кирилла, а не сквозь него
      cam.position.x += Math.sin(k * Math.PI) * 3.2;
      lx = MathUtils.lerp(tx2, lx, k); ly = MathUtils.lerp(ty2, ly, k); lz = MathUtils.lerp(tz2, lz, k);
    }
    if (!this.reduced) {
      const t = performance.now() / 1000;
      cam.position.y += Math.sin(t * 0.7) * 0.05;
      if (this.shake > 0) { this.shake -= dt; const s = this.shake * 0.5; cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; }
    }
    cam.lookAt(lx, ly, lz);
    const fov0 = portrait ? 66 : 58;
    cam.fov = fov0 + this.camBoost * (this.reduced ? 0 : 8) + (this.state === 'run' && !this.reduced ? Math.min(4, (this.speed || 0) - 12) * 0.5 : 0);
    cam.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- финалы
  crash(o) {
    this.state = 'dead'; this.endT = 0; this.endReason = 'crash';
    this.p.slideT = 0;
    this.kirill.play('Fall', { fade: 0.08 });
    this.shake = 0.6; sfx.crash(); vibrate([80, 40, 120]);
    sfx.rumble(0);
    this.emit('crash', { obstacle: o.kind });
  }

  caught() {
    if (this.state !== 'run') return;
    this.state = 'dead'; this.endT = 0; this.endReason = 'coach';
    this.kirill.play('Caught', { fade: 0.15 });
    sfx.whistle(); vibrate([60, 40, 60]); sfx.rumble(0);
    this.emit('shout', { text: 'СПІЙМАВ!' });
  }

  finish() {
    this.state = 'finish'; this.endT = 0;
    this.kirill.play('Celebrate', { fade: 0.3 });
    sfx.finish(); sfx.rumble(0); vibrate([30, 60, 30, 60, 90]);
    this.emit('arrive', this.result);
  }

  updateEnd(dt) {
    this.endT += dt;
    const p = this.p;
    if (this.state === 'dead') {
      // Кирилл падает/сдаётся, тренер добегает
      if (p.y > 0 && !p.ground) { p.vy -= G * dt; p.y = Math.max(this.groundAt(p.lane, this.d, p.y), p.y + p.vy * dt); }
      this.coachGap = Math.max(1.1, this.coachGap - dt * 9);
      if (this.coachGap <= 1.15 && this.coach.current !== this.coach.actions.Wave) this.coach.play('Wave', { fade: 0.3 });
      if (this.endT > 1.9 && !this.endSent) { this.endSent = true; this.emit('end', { ...this.result, reason: this.endReason }); }
    } else {
      // финиш: Кирилл тормозит на перроне «Нового життя», тренер отстал
      const v = Math.max(0, speedAt(this.d) * (1 - this.endT / 1.2));
      this.d += v * dt; this.coachGap += dt * 12;
      if (this.endT > 1.6 && !this.endSent) { this.endSent = true; this.emit('end', { ...this.result, reason: 'finish' }); }
    }
    this.placeHeroes(dt);
  }

  /** Прыгающий кадр → понижаем разрешение (1,5 → 1 → 0,8), чтобы держать 60 fps. */
  adaptQuality(dt) {
    if (this.paused || this.state === 'idle' || dt > 0.1) return; // разові зависання (GC, вкладка) — не привід мутнішати
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    this.lowFor = avg > 1 / 50 ? this.lowFor + 1 : 0; // два повільні вікна поспіль (~3 с), а не одна станція чи спалах
    if (this.lowFor >= 2 && this.dpr > 0.8) {
      this.lowFor = 0;
      this.dpr = this.dpr > 1 ? 1 : 0.8;
      this.renderer.setPixelRatio(this.dpr); this.resize();
    }
  }

  // шейдеры всех вариантов (інстанси, точки, тренер, буст) і буфери — під завантаженням, інакше старт забігу замирає на 1–2 с
  // Прогрів під завантаженням: шейдери (compileAsync — паралельно, KHR_parallel_shader_compile) і буфери/текстури — шматками
  // по об'єктах сцени з поступками потоку між ними: на слабкому телефоні це десятки коротких задач замість двох по секунді.
  // Світло лишається увімкненим: від кількості джерел залежать самі шейдери.
  async warm() {
    const pause = () => new Promise((r) => setTimeout(r, 0));
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const units = []; // кожен меш окремо: у Кирила на першому кадрі збирається текстура морфів — по частинах, а не все разом
    this.scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) units.push(o); });
    const waits = [];
    for (const u of units) { waits.push(this.renderer.compileAsync(u, this.camera, this.scene).catch(() => {})); await pause(); }
    await Promise.all(waits);
    for (const u of units) {
      units.forEach((x) => { x.visible = x === u; });
      this.renderer.render(this.scene, this.camera);
      await pause();
    }
    units.forEach((x) => { x.visible = true; });
    hidden.forEach((o) => { o.visible = false; });
    this.draw(); // FXAA-прохід і контрольний кадр
  }

  draw() { if (this.fxaa) this.fxaa.render(this.scene, this.camera); else this.renderer.render(this.scene, this.camera); }

  dispose() { this.renderer.setAnimationLoop(null); this.renderer.dispose(); }
}

// промінь ліхтарика на землі: вузький біля руки, ширшає й гасне вперед (v = 1 — біля тренера)
function beamTexture() {
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const f = y / (H - 1);                     // 1 — біля тренера (низ канви = ближній край площини), 0 — далеко
    const w = 0.08 + (1 - f) * 0.42, a = Math.pow(f, 0.7) * Math.min(1, (1 - f) * 8);
    for (let x = 0; x < W; x++) {
      const u = (x / (W - 1) - 0.5) / w, v = Math.max(0, 1 - u * u) ** 2 * a;
      const i = (y * W + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = v * 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

// вбудована графіка Intel (HD/UHD/Iris) або невідомий GPU — вважаємо слабкою
function weakGpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !name || /intel/i.test(name);
  } catch { return true; }
}

const easeInOut =(t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const HALO = { good: [0.21, 0.88, 0.55], bad: [1.0, 0.33, 0.27], power: [1.0, 0.82, 0.25] };
const r3 = (a) => a[Math.floor(Math.random() * a.length)];
export const fmtDelta = (kg) => `${kg < 0 ? '−' : '+'}${Math.abs(kg).toFixed(1).replace('.', ',')} кг`;
