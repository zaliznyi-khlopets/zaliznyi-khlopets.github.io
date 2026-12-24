// Ядро раннера: фізика Кирила, траса з плану (patterns.js), зіткнення, бонуси і сили, комбо, тренер, камера.
// Світ біжить у −Z: гравець на z = −d (d — пройдені метри). Колії 0/1/2 → x = LANES[i].
// У кадрі нічого не створюється: пули інстансів, переписувані масиви, одні й ті самі об'єкти подій.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Vector3, Group, BufferGeometry, BufferAttribute, Points, PointsMaterial,
  AdditiveBlending, SRGBColorSpace, ACESFilmicToneMapping, MathUtils, DirectionalLight, PointLight, PCFShadowMap,
  Mesh, PlaneGeometry, RingGeometry, CylinderGeometry, SphereGeometry, DoubleSide, MeshBasicMaterial, CanvasTexture, RepeatWrapping, Sprite, SpriteMaterial, Color,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { World, LANES, LANE, STATIONS, FINISH_AT, GLOW } from './world.js';
import * as consists from './consists.js';
import { sfx, vibrate } from './audio.js';
import { Fxaa, GRADE } from './post.js';
import {
  PHYS, speedAt, heavyK, buildTrack, CAR_LEN, adoptRakes, canLandOnTrain,
  didCrossTrigger, isSideBlockedByTop, resolveJunkCollision, resolveTunnelRoofCollision,
  resolveBridgeWind, resolvePowerSwitch, resolveChoiceGate,
  resolveBridgeGap, resolveLightningStrike, evalRoofKing,
  MAX_RUN_KG, expressDifficulty, expressHeartCap, ironWillTuning,
} from './patterns.js';
import { makeProps } from './props.js';
import { BossController, BOSS_DEFS } from './boss.js';
import { pickPerkPair, computeBuildSynergies } from './perks.js';
import { getExpressBiome, expressBossForLap } from './biomes.js';
import { rookieConfig } from './rookie.js';
import { capHearts } from './retention.js';
import { WINTER } from '../season.js';
import { loadRailSkate, loadJetpack } from './hero.js';
import { SKATE_PICKUP_PITCH, SKATE_SPARK_INTERVAL } from './skate.js';
import { JETPACK_PICKUP_PITCH } from './gear.js';

export { speedAt, canLandOnTrain, isSideBlockedByTop };
export { bakeTextures } from './world.js';
export const START_KG = 190;
export const MIN_KG = 90;
const { G, JUMP_V, ROOF } = PHYS;
const SLIDE_T = 0.7;
const AHEAD = 200;          // на скільки метрів уперед стоїть траса на сцені
const BOOST_T = 6.5, BOOST_K = 1.6;
const SHIELD_T = 12, MAGNET_T = 10, JETPACK_T = 5.5, JETPACK_Y = 6.8, BOARD_BASE_T = 10;
const JUMP_BUF = 0.15, COYOTE = 0.12;
// комбо «чистий біг»: корисне підряд без шкідливого й без спотикань → множник скидання ваги
export const COMBO = [[0, 1], [8, 1.25], [18, 1.5], [32, 1.75]];
export const COMBO_GREED = [[0, 1], [8, 1.25], [16, 1.5], [26, 1.75], [38, 2.0], [52, 2.25]];

export const ITEMS = {
  water: { model: 'item_water', kg: -0.25, good: true, label: 'Вода' },
  broccoli: { model: 'item_broccoli', kg: -0.35, good: true, label: 'Броколі' },
  dumbbell: { model: 'item_dumbbell', kg: -0.8, good: true, label: 'Гантель' },
  soda: { model: 'item_soda', kg: 0.8, good: false, label: 'Газування', coach: 2.6 },
  hotdog: { model: 'item_hotdog', kg: 1.2, good: false, label: 'Хот-дог', coach: 3.4 },
  burger: { model: 'item_burger', kg: 1.6, good: false, label: 'Бургер', coach: 4.2 },
  shawarma: { model: 'item_shawarma', kg: 2.0, good: false, label: 'Шаурма', coach: 5.0 },
  sneakers: { model: 'item_sneakers', power: 'shield', label: 'Кросівки' },
  tarpan: { power: 'boost', label: '«Тарпан»' },
  whistle: { model: 'item_whistle', power: 'whistle', label: 'Свисток машиніста', prop: true },
  magnet: { model: 'item_magnet', power: 'magnet', label: 'Магніт', prop: true },
  heart: { model: 'item_heart', power: 'heart', label: 'Друге дихання', prop: true },
  gift: { model: 'item_gift', power: 'gift', label: 'Різдвяний подарунок', prop: true },
  jetpack: { power: 'jetpack', label: 'Турбо-ранець', custom: true },
  board: { power: 'board', label: 'Рейковий скейт', custom: true },
};

const OLD_MODELS = ['tarpan_head', 'tarpan_car', 'elektrychka_head', 'elektrychka_car', 'loco_electric', 'loco_diesel', 'coach', 'boxcar', 'tank', 'flatcar'];
const SMALL = { signal: 'signal_dwarf', beam: 'catenary_low', buffer: 'buffer_stop', cart: 'cart' };

export class Runner {
  constructor(opts) { for (const _ of this.build(opts)); } // eslint-disable-line no-unused-vars

  /** Те саме, що new Runner, але кроками build() з поступкою потоку між ними: не одна довга задача на старті. */
  static async create(opts, pause) {
    const r = Object.create(Runner.prototype);
    for (const _ of r.build(opts)) await pause(); // eslint-disable-line no-unused-vars
    return r;
  }

  *build({ canvas, park, items, heroes, reduced = false }) {
    this.reduced = reduced;
    this.park = park; this.items = items;
    this.listeners = {};
    const aaQ = new URLSearchParams(location.search).get('aa');
    const usePost = new URLSearchParams(location.search).get('fxaa') !== '0';
    const aa = !usePost && (aaQ ? aaQ === '1' : devicePixelRatio < 1.5 && (!weakGpu() || innerWidth * innerHeight < 1.1e6));
    const r = this.renderer = new WebGLRenderer({ canvas, antialias: aa, powerPreference: 'high-performance', stencil: false });
    this.fxaa = usePost ? new Fxaa(r) : null;
    this.dpr = Math.min(devicePixelRatio, 1.5);
    r.setPixelRatio(this.dpr);
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = ACESFilmicToneMapping; r.toneMappingExposure = 1.24;
    r.shadowMap.enabled = !weakGpu();
    r.shadowMap.type = PCFShadowMap;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(60, 1, 0.1, 500);
    this.world = new World(this.scene, park, { reduced });
    this.world.buildEnv(r);
    // контактний дріт над колією: коли камера над ним (Кирило на даху), він ріже кадр навпіл крізь героя — гасимо
    this.wireMat = this.world.wires?.material || null;
    if (this.wireMat) this.wireMat.transparent = true;
    this.props = makeProps(park);
    // составы: з контракту S5-W (consists.RAKES/TRAIN_MODELS/POOL_CAP), а до нього — старий парк S4
    this.rakes = adoptRakes(consists.RAKES);
    const models = consists.TRAIN_MODELS || OLD_MODELS;
    const cap = consists.POOL_CAP
      ? Object.fromEntries(models.map((n) => [n, Math.ceil(consists.POOL_CAP[n] * 1.5)])) // наш обрій 200 м, а не 170
      : { coach: 24, boxcar: 22, tank: 18, flatcar: 14, loco_diesel: 12, loco_electric: 10, elektrychka_head: 12, elektrychka_car: 12, tarpan_head: 8, tarpan_car: 8 };
    this.lens = Object.fromEntries([...new Set([...models, ...Object.keys(CAR_LEN)])].map((k) => [k, park.models[k]?.extras?.length ?? CAR_LEN[k] ?? 14]));
    // справжній верх моделі: глухий состав (електричка 4,86, 2ТЕ116 3,8, цистерна 4,5) вищий за дах 3,57 з плану траси
    this.heights = Object.fromEntries(Object.entries(park.models).map(([k, m]) => [k, m.box?.max.y ?? 0]));
    yield;

    // пули
    this.pools = {};
    for (const n of models) if (park.models[n] || !consists.TRAIN_MODELS) this.addPool(n, park.instanced(n, cap[n]));
    for (const [n, c] of [['ramp', 6], ['signal_dwarf', 14], ['catenary_low', 10]]) this.addPool(n, park.instanced(n, c));
    for (const [n, c] of [['barrier_post', 12], ['barrier_arm', 12], ['cart', 6], ['buffer_stop', 8], ['tunnel_portal', 2], ['tunnel_tube', 24], ['bridge_truss', 30]]) this.addPool(n, this.props.instanced(n, c));
    this.itemPools = {};
    for (const [k, v] of Object.entries(ITEMS)) {
      if (!v.model) continue;
      const n = k === 'sneakers' || v.prop ? 3 : 40;
      this.itemPools[k] = v.prop ? this.props.instanced(v.model, n) : items.instanced(v.model, n);
      this.scene.add(this.itemPools[k].object);
    }
    this.itemPools.tarpan = park.instanced('tarpan_head', 3); this.scene.add(this.itemPools.tarpan.object); // жетон — міні-«Тарпан»
    // 3D-меші нових механік: Турбо-ранець (GLB з Blender) та Рейковий скейт (GLB з Blender)
    this.jetpackPickups = Array.from({ length: 3 }, () => {
      const g = new Group();
      g.visible = false;
      this.scene.add(g);
      return g;
    });
    loadJetpack().then((tpl) => {
      for (const slot of this.jetpackPickups) {
        const model = tpl.clone(true);
        model.rotation.x = JETPACK_PICKUP_PITCH;
        model.scale.setScalar(1.32);
        model.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = false;
          o.receiveShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m && m.name === 'M_JetNeon') {
              m.toneMapped = false;
              if (m.emissive) m.emissiveIntensity = 1.65;
            }
          }
        });
        slot.add(model);
      }
    }).catch((e) => console.warn('jetpack pickup load failed', e));
    // Рейковий скейт: GLB-клони з Blender (public/models/rail_skate.glb) замість старих прямокутників
    this.boardPickups = Array.from({ length: 3 }, () => {
      const g = new Group();
      g.visible = false;
      this.scene.add(g);
      return g;
    });
    loadRailSkate().then((tpl) => {
      for (const slot of this.boardPickups) {
        const model = tpl.clone(true);
        model.rotation.x = SKATE_PICKUP_PITCH;
        model.scale.setScalar(1.18);
        model.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = false;
          o.receiveShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m && m.name === 'M_SkateNeon') {
              m.toneMapped = false;
              if (m.emissive) m.emissiveIntensity = 1.6;
            }
          }
        });
        slot.add(model);
      }
    }).catch((e) => console.warn('rail_skate pickup load failed', e));
    this.boardSparkT = 0;
    // Гідравлічні пружини на коліях (Blender GLB з track_gates.glb)
    this.springGlowMats = [];
    this.springGoldMats = [];
    this.springPads = Array.from({ length: 4 }, () => {
      const pad = new Group();
      pad.visible = false;
      this.scene.add(pad);
      return { mesh: pad, model: null, bounceT: 0, active: false, lane: 1, d: 0, used: false };
    });
    // Боковий вітер на мостах: м’які пір’ясті стрічки з альфа-градієнтом крізь усі 3 колії
    this.windStreaks = new Group();
    const windCv = document.createElement('canvas'); // vfx-only
    windCv.width = 256; windCv.height = 32;
    const wctx = windCv.getContext('2d');
    const wimg = wctx.createImageData(256, 32);
    for (let y = 0; y < 32; y++) {
      const ny = (y / 31) * 2 - 1;
      const vy = Math.exp(-ny * ny * 3.8);
      for (let x = 0; x < 256; x++) {
        const u = x / 255;
        const fade = Math.pow(Math.sin(u * Math.PI), 1.35) * (0.72 + 0.28 * u);
        const a = Math.max(0, Math.min(255, Math.round(vy * fade * 255)));
        const k = (y * 256 + x) * 4;
        wimg.data[k] = 225; wimg.data[k + 1] = 248; wimg.data[k + 2] = 255; wimg.data[k + 3] = a;
      }
    }
    wctx.putImageData(wimg, 0, 0);
    this.windStreakTex = new CanvasTexture(windCv); // vfx-only
    const windColors = [0x8ef0ff, 0xd8faff, 0x3ae6ff];
    this.windRibbonMeta = [];
    for (let i = 0; i < 14; i++) {
      const len = 4.2 + ((i * 1.37) % 4.8);
      const h = 0.14 + ((i * 0.071) % 0.24);
      const baseOp = 0.36 + ((i * 0.13) % 0.36);
      const mat = new MeshBasicMaterial({ // vfx-only
        color: windColors[i % windColors.length], map: this.windStreakTex,
        transparent: true, opacity: 0, blending: AdditiveBlending,
        depthWrite: false, side: DoubleSide, toneMapped: false,
      });
      const s = new Mesh(new PlaneGeometry(len, h), mat); // vfx-only
      const baseY = 0.55 + ((i * 0.67) % 3.1);
      const baseZ = -(4.0 + i * 1.65);
      s.position.set(((i * 3.7) % 18) - 9, baseY, baseZ);
      this.windStreaks.add(s);
      this.windRibbonMeta.push({ mat, baseOp, baseY, speed: 20 + (i % 5) * 4.2, offset: i * 1.9, tilt: ((i % 3) - 1) * 0.03 });
    }
    this.windStreaks.visible = false;
    this.scene.add(this.windStreaks);

    // Турбо-рейки: індукційні шевронні смуги прискорення (Blender GLB з track_gates.glb)
    this.stripCyanMats = [];
    this.stripGoldMats = [];
    this.speedStrips = Array.from({ length: 3 }, () => {
      const g = new Group();
      g.visible = false;
      this.scene.add(g);
      return { mesh: g, active: false, lane: 1, d: 0, used: false };
    });

    // Подвійні «Ворота вибору»: смарагдові (безпечні) vs золоті (ризик + скейт) (Blender GLB + табло)
    const makeGateArch = (borderHex, bgRgba, title, sub) => {
      const g = new Group();
      const veil = new Mesh(
        new PlaneGeometry(2.36, 3.24), // vfx-only
        new MeshBasicMaterial({ color: borderHex, transparent: true, opacity: 0.13, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }),
      );
      veil.position.set(0, 1.62, 0);
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 144;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = bgRgba;
      ctx.beginPath(); ctx.roundRect(6, 6, 500, 132, 22); ctx.fill();
      ctx.strokeStyle = borderHex; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.roundRect(10, 10, 492, 124, 20); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = borderHex; ctx.font = '800 54px "Fixel Display", sans-serif';
      ctx.fillText(title, 256, 56);
      ctx.fillStyle = '#EEF1FA'; ctx.font = '700 27px "Fixel Display", sans-serif';
      ctx.fillText(sub, 256, 106);
      const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace;
      const sign = new Mesh(new PlaneGeometry(2.9, 0.82), new MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
      sign.position.set(0, 3.79, 0.105);
      g.add(veil, sign);
      g.visible = false;
      this.scene.add(g);
      return g;
    };
    this.choiceGates = Array.from({ length: 2 }, () => ({
      safeMesh: makeGateArch('#35E08B', 'rgba(8, 28, 20, 0.92)', '−3 КГ', '+20 ВОЛЯ'),
      riskMesh: makeGateArch('#FFD23F', 'rgba(32, 22, 6, 0.92)', '−6 КГ', '+СКЕЙТ · РИЗИК'),
      active: false, d: 0, safeLane: 0, riskLane: 2, used: false,
    }));

    // Єдине завантаження 3D-моделей колійних воріт, турбо-рейок і пружин (public/models/world/track_gates.glb)
    new GLTFLoader().load(
      new URL('/models/world/track_gates.glb', location.href).href,
      (gltf) => {
        const root = gltf.scene;
        const gateTpl = root.getObjectByName('ChoiceGate');
        const stripTpl = root.getObjectByName('TurboStrip');
        const springTpl = root.getObjectByName('SpringPad');

        const cloneGateWithTint = (tpl, hex) => {
          const clone = tpl.clone(true);
          clone.traverse((o) => {
            if (!o.isMesh) return;
            o.castShadow = false;
            o.receiveShadow = true;
            const applyTint = (m) => {
              if (!m || m.name !== 'M_GateAccent') return m;
              const cm = m.clone();
              cm.toneMapped = false;
              cm.color.set(hex);
              if (cm.emissive) { cm.emissive.set(hex); cm.emissiveIntensity = 2.6; }
              return cm;
            };
            o.material = Array.isArray(o.material) ? o.material.map(applyTint) : applyTint(o.material);
          });
          return clone;
        };

        if (gateTpl) {
          for (const cg of this.choiceGates) {
            cg.safeMesh.add(cloneGateWithTint(gateTpl, '#35E08B'));
            cg.riskMesh.add(cloneGateWithTint(gateTpl, '#FFD23F'));
          }
        }

        if (stripTpl) {
          const sharedStripMats = new Map();
          for (const st of this.speedStrips) {
            const clone = stripTpl.clone(true);
            clone.traverse((o) => {
              if (!o.isMesh) return;
              o.castShadow = false;
              o.receiveShadow = true;
              const bindPulse = (m) => {
                if (!m || (m.name !== 'M_StripCyan' && m.name !== 'M_StripGold')) return m;
                if (!sharedStripMats.has(m.name)) {
                  const cm = m.clone();
                  cm.toneMapped = false;
                  if (cm.emissive) cm.emissiveIntensity = 2.2;
                  sharedStripMats.set(m.name, cm);
                  if (m.name === 'M_StripCyan') this.stripCyanMats.push(cm);
                  else this.stripGoldMats.push(cm);
                }
                return sharedStripMats.get(m.name);
              };
              o.material = Array.isArray(o.material) ? o.material.map(bindPulse) : bindPulse(o.material);
            });
            st.mesh.add(clone);
          }
        }

        if (springTpl) {
          const sharedSpringMats = new Map();
          for (const sp of this.springPads) {
            const clone = springTpl.clone(true);
            clone.traverse((o) => {
              if (!o.isMesh) return;
              o.castShadow = false;
              o.receiveShadow = true;
              const bindGlow = (m) => {
                if (!m || (m.name !== 'M_SpringGlow' && m.name !== 'M_SpringGold')) return m;
                if (!sharedSpringMats.has(m.name)) {
                  const cm = m.clone();
                  cm.toneMapped = false;
                  if (cm.emissive) cm.emissiveIntensity = 2.3;
                  sharedSpringMats.set(m.name, cm);
                  if (m.name === 'M_SpringGlow') this.springGlowMats.push(cm);
                  else this.springGoldMats.push(cm);
                }
                return sharedSpringMats.get(m.name);
              };
              o.material = Array.isArray(o.material) ? o.material.map(bindGlow) : bindGlow(o.material);
            });
            sp.model = clone;
            sp.mesh.add(clone);
          }
        }
      },
      undefined,
      (e) => console.warn('track_gates.glb', e),
    );

    // Обрив мосту + сталевий трамплін (Blender GLB + легка анімована гладь води внизу)
    this.bridgeGapRig = new Group();
    this.chasmBeaconMats = [];
    const wgCv = document.createElement('canvas'); // vfx-only
    wgCv.width = 128; wgCv.height = 128;
    const wgCtx = wgCv.getContext('2d');
    wgCtx.fillStyle = '#041225';
    wgCtx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 24; i++) {
      const ry = (i * 19 + 7) % 128;
      const rx = (i * 37) % 96;
      const rw = 18 + (i * 13) % 34;
      wgCtx.fillStyle = i % 3 === 0 ? 'rgba(42,188,220,0.34)' : 'rgba(18,96,142,0.42)';
      wgCtx.fillRect(rx, ry, rw, 3);
    }
    this.chasmWaterTex = new CanvasTexture(wgCv); // vfx-only
    this.chasmWaterTex.colorSpace = SRGBColorSpace;
    this.chasmWaterTex.wrapS = RepeatWrapping;
    this.chasmWaterTex.wrapT = RepeatWrapping;
    this.chasmWaterMat = new MeshBasicMaterial({ // vfx-only
      map: this.chasmWaterTex, color: 0x3ba8c8, transparent: true, opacity: 0.78, side: DoubleSide,
    });
    const waterGlint = new Mesh(new PlaneGeometry(2.96, 11.9).rotateX(-Math.PI / 2), this.chasmWaterMat); // vfx-only
    waterGlint.position.set(0, 0.042, 0);
    this.bridgeGapRig.add(waterGlint);
    this.bridgeGapRig.visible = false;
    this.scene.add(this.bridgeGapRig);
    new GLTFLoader().load(
      new URL('/models/world/bridge_chasm.glb', location.href).href,
      (gltf) => {
        const root = gltf.scene;
        root.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = false;
          o.receiveShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const mat of mats) {
            if (!mat) continue;
            if (mat.name === 'M_RampGlow' || mat.name === 'M_RampGold') {
              mat.toneMapped = false;
              if (mat.emissive) mat.emissiveIntensity = 2.0;
            } else if (mat.name === 'M_BeaconRed') {
              mat.toneMapped = false;
              if (mat.emissive) mat.emissiveIntensity = 3.0;
              if (!this.chasmBeaconMats.includes(mat)) this.chasmBeaconMats.push(mat);
            }
          }
        });
        this.bridgeGapRig.add(root);
      },
      undefined,
      (e) => console.warn('bridge_chasm.glb', e),
    );

    // Штормова блискавка: кільце-приціл на рейках + процедурний розгалужений розряд із неба (без циліндрів)
    this.lightningRig = new Group();
    this.lightningRing = new Mesh(
      new RingGeometry(0.72, 1.24, 36).rotateX(-Math.PI / 2), // vfx-only
      new MeshBasicMaterial({ color: '#00F5D4', transparent: true, opacity: 0.96, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }),
    );
    this.lightningRing.position.y = 0.19;
    this.lightningRingInner = new Mesh(
      new RingGeometry(0.32, 0.44, 28).rotateX(-Math.PI / 2), // vfx-only
      new MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }),
    );
    this.lightningRingInner.position.y = 0.20;
    this.lightningDisc = new Mesh(
      new PlaneGeometry(3.0, 3.0).rotateX(-Math.PI / 2), // vfx-only
      new MeshBasicMaterial({ map: GLOW, color: '#6EF6FF', transparent: true, opacity: 0.82, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }),
    );
    this.lightningDisc.position.y = 0.16;
    this.lightningImpactGlow = new Mesh(
      new PlaneGeometry(4.6, 4.6).rotateX(-Math.PI / 2), // vfx-only
      new MeshBasicMaterial({ map: GLOW, color: '#FFFFFF', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }),
    );
    this.lightningImpactGlow.position.y = 0.21;
    this.lightningSkyGlow = new Mesh(
      new PlaneGeometry(22, 10), // vfx-only
      new MeshBasicMaterial({ map: GLOW, color: '#6EF6FF', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }),
    );
    this.lightningSkyGlow.position.set(0, 22.5, -0.35);
    this.lightningBolt = new Group();
    this._boltMaxSegs = 64;
    this._boltCorePos = new Float32Array(this._boltMaxSegs * 6 * 3);
    this._boltHaloPos = new Float32Array(this._boltMaxSegs * 6 * 3);
    const boltCoreGeo = new BufferGeometry();
    boltCoreGeo.setAttribute('position', new BufferAttribute(this._boltCorePos, 3));
    boltCoreGeo.setDrawRange(0, 0);
    const boltHaloGeo = new BufferGeometry();
    boltHaloGeo.setAttribute('position', new BufferAttribute(this._boltHaloPos, 3));
    boltHaloGeo.setDrawRange(0, 0);
    this._boltCoreMat = new MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 1, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
    this._boltHaloMat = new MeshBasicMaterial({ color: '#00F5D4', transparent: true, opacity: 0.62, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
    this._boltCoreMesh = new Mesh(boltCoreGeo, this._boltCoreMat); // vfx-only
    this._boltCoreMesh.frustumCulled = false;
    this._boltHaloMesh = new Mesh(boltHaloGeo, this._boltHaloMat); // vfx-only
    this._boltHaloMesh.frustumCulled = false;
    this.lightningBolt.add(this._boltHaloMesh, this._boltCoreMesh, this.lightningSkyGlow);
    this.lightningBolt.visible = false;
    this.lightningRig.add(this.lightningRing, this.lightningRingInner, this.lightningDisc, this.lightningImpactGlow, this.lightningBolt);
    this.lightningRig.visible = false;
    this.scene.add(this.lightningRig);
    this._lightningFlashT = 0;

    // Гігантський індустріальний портал зміни біому Експресу (Blender GLB + енергетична завіса + табло)
    this.biomePortal = new Group();
    this.portalNeonMats = [];
    this._portalHex = '#00F5D4';
    this.portalVeilMat = new MeshBasicMaterial({ color: '#00F5D4', transparent: true, opacity: 0.14, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
    const bpVeil = new Mesh(new PlaneGeometry(9.7, 5.68), this.portalVeilMat); bpVeil.position.set(0, 2.84, 0); // vfx-only
    this.portalCanvas = document.createElement('canvas');
    this.portalCanvas.width = 1024; this.portalCanvas.height = 192;
    this.portalTex = new CanvasTexture(this.portalCanvas);
    this.portalTex.colorSpace = SRGBColorSpace;
    const bpSign = new Mesh(
      new PlaneGeometry(7.92, 1.14),
      new MeshBasicMaterial({ map: this.portalTex, transparent: true, side: DoubleSide, toneMapped: false }),
    );
    bpSign.position.set(0, 6.42, 0.72);
    this.biomePortal.add(bpVeil, bpSign);
    this.biomePortal.visible = false;
    this.scene.add(this.biomePortal);
    new GLTFLoader().load(
      new URL('/models/world/biome_portal.glb', location.href).href,
      (gltf) => {
        const root = gltf.scene;
        root.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = false;
          o.receiveShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const mat of mats) {
            if (!mat || mat.name !== 'M_PortalNeon') continue;
            mat.toneMapped = false;
            mat.color.set(this._portalHex);
            if (mat.emissive) {
              mat.emissive.set(this._portalHex);
              mat.emissiveIntensity = 2.2;
            }
            if (!this.portalNeonMats.includes(mat)) this.portalNeonMats.push(mat);
          }
        });
        this.biomePortal.add(root);
      },
      undefined,
      (e) => console.warn('biome_portal.glb', e),
    );
    // наклейки стрілок і вода під мостом — звичайні меші, по кілька
    this.decals = Array.from({ length: 4 }, () => { const m = this.props.switchDecal(); this.scene.add(m); return m; });
    this.water = this.props.water(); this.scene.add(this.water);
    yield;

    // ореоли під бонусами: зелений — корисне, червоний — шкідливе, жовтий — сила
    const NH = 140;
    this.haloPos = new Float32Array(NH * 3); this.haloCol = new Float32Array(NH * 3);
    const hg = new BufferGeometry();
    hg.setAttribute('position', new BufferAttribute(this.haloPos, 3)); hg.setAttribute('color', new BufferAttribute(this.haloCol, 3));
    this.halos = new Points(hg, new PointsMaterial({ map: GLOW, size: 2.3, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.75 }));
    this.halos.frustumCulled = false; this.scene.add(this.halos);

    // пул частинок: збір предметів, приземлення, підкат, іскри «Тарпана» (0 алокацій у кадрі)
    const NF = 128;
    this.fxN = NF;
    this.fxPos = new Float32Array(NF * 3); this.fxCol = new Float32Array(NF * 3); this.fxBase = new Float32Array(NF * 3);
    this.fxVel = new Float32Array(NF * 3); this.fxLife = new Float32Array(NF); this.fxMax = new Float32Array(NF);
    this.fxPos.fill(-999); this.fxCursor = 0; this.fxTmpC = new Color();
    const fg = new BufferGeometry();
    fg.setAttribute('position', new BufferAttribute(this.fxPos, 3)); fg.setAttribute('color', new BufferAttribute(this.fxCol, 3));
    this.fxPoints = new Points(fg, new PointsMaterial({ map: GLOW, size: 0.44, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.95 }));
    this.fxPoints.frustumCulled = false; this.scene.add(this.fxPoints);

    // фари зустрічних потягів: пул із 6 спрайтів (по 2 на потяг)
    this.headlightFree = Array.from({ length: 6 }, () => {
      const sp = new Sprite(new SpriteMaterial({ map: GLOW, color: 0xfff0cc, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
      sp.scale.setScalar(2.4); sp.visible = false; this.scene.add(sp); return sp;
    });

    this.kirill = heroes.kirill; this.coach = heroes.coach;
    this.scene.add(this.kirill.object, this.kirill.shadow, this.coach.object, this.coach.shadow);

    this.boostTrain = new Group();
    const bl = consists.layout(park, ['tarpan_head', 'tarpan_car']);
    for (const c of bl.cars) { const m = park.mesh(c.name); m.position.z = c.z; this.boostTrain.add(m); }
    this.tarpanSponsors = [];
    this.tarpanSponsorIdx = 0;
    const tpCanvas = document.createElement('canvas');
    tpCanvas.width = 1024; tpCanvas.height = 160;
    const tpTex = new CanvasTexture(tpCanvas);
    tpTex.colorSpace = SRGBColorSpace;
    tpTex.anisotropy = 4;
    this.tarpanPlate = new Mesh(
      new PlaneGeometry(6.8, 1.06),
      new MeshBasicMaterial({ map: tpTex, toneMapped: false, transparent: true }),
    );
    this.tarpanPlate.position.set(0, 4.35, -11);
    this.tarpanPlate.rotation.y = Math.PI;
    this.tarpanPlate.visible = false;
    this.tarpanPlate.userData = { canvas: tpCanvas, tex: tpTex };
    this.boostTrain.add(this.tarpanPlate);
    this.boostTrain.rotation.y = Math.PI; this.boostTrain.visible = false;
    this.scene.add(this.boostTrain);

    this.beam = new Mesh(new PlaneGeometry(7, 24).rotateX(-Math.PI / 2).translate(0, 0, -12),
      new MeshBasicMaterial({ map: beamTexture(), color: 0xfff0c8, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0 }));
    this.longShadow = new Mesh(new PlaneGeometry(1.6, 7).rotateX(-Math.PI / 2).translate(0, 0, -3.2),
      new MeshBasicMaterial({ color: 0x000000, map: GLOW, transparent: true, depthWrite: false, opacity: 0 }));
    this.beam.visible = this.longShadow.visible = false; this.beamK = 0;
    this.scene.add(this.beam, this.longShadow);

    this.fill = new DirectionalLight(0xffe2b8, 0); this.scene.add(this.fill, this.fill.target);
    this.heroBeam = new Mesh(
      new PlaneGeometry(8.5, 34).rotateX(-Math.PI / 2).translate(0, 0, -17),
      new MeshBasicMaterial({ map: beamTexture(), color: 0xfff0cc, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0 }),
    );
    this.heroBeam.visible = false;
    this.scene.add(this.heroBeam);
    this.heroLight = new PointLight(0xffd23f, 0, 18, 1.5);
    this.actionLight = new PointLight(0xfff0cc, 0, 28, 1.5);
    this.scene.add(this.heroLight, this.actionLight);
    this.shockRing = new Mesh(
      new RingGeometry(0.55, 1.15, 32).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0, side: DoubleSide, blending: AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    this.shockRing.visible = false;
    this.shockT = 0;
    this.scene.add(this.shockRing);
    // 3D-шлейф швидкості за Кирилом (0 алокацій у кадрі, м'який градієнтний альфа-фейд)
    this.trailN = 14;
    this.trailPts = Array.from({ length: 14 }, () => new Vector3());
    this.trailPos = new Float32Array(14 * 2 * 3);
    const trailUv = new Float32Array(14 * 2 * 2);
    for (let i = 0; i < 14; i++) {
      const v = i / 13;
      trailUv[i * 4] = 0; trailUv[i * 4 + 1] = v;
      trailUv[i * 4 + 2] = 1; trailUv[i * 4 + 3] = v;
    }
    const tg = new BufferGeometry(); // vfx-only
    tg.setAttribute('position', new BufferAttribute(this.trailPos, 3));
    tg.setAttribute('uv', new BufferAttribute(trailUv, 2));
    const idx = [];
    for (let i = 0; i < 13; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, b, c, b, d, c); }
    tg.setIndex(idx);
    const trailCanvas = document.createElement('canvas'); // vfx-only
    trailCanvas.width = 64; trailCanvas.height = 64;
    const tctx = trailCanvas.getContext('2d');
    const img = tctx.createImageData(64, 64);
    for (let y = 0; y < 64; y++) {
      const v = 1 - y / 63; // v=0 right behind hero, v=1 tail end
      const fadeIn = Math.min(1, v / 0.14);
      const fadeOut = (1 - v) * (1 - v);
      const lv = fadeIn * fadeOut;
      for (let x = 0; x < 64; x++) {
        const u = x / 63;
        const lu = Math.sin(u * Math.PI);
        const a = Math.max(0, Math.min(255, Math.round(lu * lu * lv * 255)));
        const k = (y * 64 + x) * 4;
        img.data[k] = 255; img.data[k + 1] = 255; img.data[k + 2] = 255; img.data[k + 3] = a;
      }
    }
    tctx.putImageData(img, 0, 0);
    const trailTex = new CanvasTexture(trailCanvas); // vfx-only
    this.trailMat = new MeshBasicMaterial({ color: 0xffd23f, map: trailTex, transparent: true, opacity: 0.30, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }); // vfx-only
    this.trailMesh = new Mesh(tg, this.trailMat); // vfx-only
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.scene.add(this.trailMesh);
    this.boss = new BossController(this);
    this.skin = 'default';
    this.forceDark = null;
    this.perks = new Map();
    this.buildSynergies = { points: { agility: 0, strength: 0, greed: 0 }, active: [] };
    this.overdriveMult = 1; this.overdriveSpeed = 1;
    this.rookie = false;
    this.rookieCfg = rookieConfig(false);
    this.dailyBonusMult = 1;
    this.testGodMode = false; this.virtualDeaths = [];
    this.will = 0; this.ironLockoutT = 0; this.hitStop = 0; this.perkPause = false; this.perkOptions = null; this.guidePause = false;
    this.tmpV = new Vector3();
    this.shake = 0;
    this.frameTimes = []; this.lowFor = 0;
    // події, що летять щокадру, — одні й ті самі об'єкти
    this.ev = {
      progress: { d: 0 }, coach: { gap: 0 }, power: { kind: '', left: 0 },
      weight: { kg: 0, lost: 0, delta: 0 }, will: { pct: 0, ready: false, active: false, left: 0 },
    };
    this.obstacles = []; this.pickups = [];
    this.resize();
  }

  addPool(name, pool) { this.pools[name] = pool; this.scene.add(pool.object); }
  on(type, fn) { (this.listeners[type] ||= []).push(fn); }
  emit(type, data) { const l = this.listeners[type]; if (l) for (let i = 0; i < l.length; i++) l[i](data); }

  resize() {
    const w = this.renderer.domElement.clientWidth || innerWidth, h = this.renderer.domElement.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 66 : 58;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- стан
  reset(seed) {
    this.seed = seed;
    for (const o of this.obstacles) this.freeObstacle(o);
    for (const p of this.pickups) this.freePickup(p);
    this.obstacles.length = 0; this.pickups.length = 0;
    this.track = buildTrack(seed, { lens: this.lens, rakes: this.rakes });
    // коли кожна перешкода з'являється на сцені: рухомі — раніше (їдуть назустріч з-за обрію)
    for (const o of this.track.obstacles) o.appear = o.s ? o.d - (AHEAD - 10) / (1 - o.s) : o.d - AHEAD;
    this.spawnOrder = [...this.track.obstacles].sort((a, b) => a.appear - b.appear);
    this.oi = 0; this.ii = 0; this.ei = 0;
    this.clears = [];  // відрізки, де «Тарпан» чи свисток розчистили колію: [від, до]
    this.p = {
      lane: 1, laneFrom: 1, x: 0, vx: 0, y: 0, vy: 0, ground: true, slideT: 0, coyote: 0, jumpBuf: 0, airSlide: false,
      airJumps: 0, ironT: 0, jetpackT: 0, boardT: 0,
      cut: false, takeoff: 0, shieldT: 0, boostT: 0, invulnT: 0, magnetT: 0, hearts: 0, stumbleT: 0, speedK: 1, landK: 0, onRoof: false,
    };
    this.d = 0; this.kg = START_KG; this.lostKg = 0; this.shownKg = START_KG; this.time = 0;
    this.coachGap = 9; this.state = 'idle'; this.stationNext = 1; this.paused = false; this.shoutT = 0; this.clackD = 0;
    this.rookie = this.rookie ?? false; this.rookieCfg = rookieConfig(this.rookie);
    this.will = 0; this.ironLockoutT = 0; this.willSent = -1; this.hitStop = 0; this.perkPause = false; this.perkOptions = null; this.guidePause = false;
    this.perks = new Map(); this.buildSynergies = { points: { agility: 0, strength: 0, greed: 0 }, active: [] };
    this.overdriveMult = 1; this.overdriveSpeed = 1; this.dumbbellHits = 0;
    this.virtualDeaths = [];
    this.bossesTriggered = new Set(); this.nextExpressBossD = FINISH_AT + 480;
    this.nextGiftD = 320; this.nextJetpackD = 620; this.nextBoardD = 430; this.nextSpringD = 290;
    this.lastSwipeDir = 0; this.lastSwipeAt = -9; this.surgeT = 0; this.surgeSpeed = 1;
    this.slowMoT = 0; this.slowMoScale = 1; this.camRoll = 0;
    this.roofCarId = null; this.roofStreak = 0; this.roofKingOn = false;
    this.activeWind = null; this.nextStripD = 230; this.nextChoiceD = 470;
    this.lightning = null; this.nextLightningD = 1150; this.portalState = null; this._lightningFlashT = 0;
    this._debugGapHold = false; this._debugLightHold = false; this.bridgeGapRig.visible = false;
    this.lightningRig.visible = false; this.lightningBolt.visible = false;
    this.lightningImpactGlow.material.opacity = 0; this.lightningSkyGlow.material.opacity = 0;
    this.biomePortal.visible = false;
    this.windStreaks.visible = false; this.emit('wind', null);
    for (const st of this.speedStrips) { st.active = false; st.mesh.visible = false; }
    for (const cg of this.choiceGates) { cg.active = false; cg.safeMesh.visible = false; cg.riskMesh.visible = false; }
    this.expressHeartsGiven = 0; this.currentBiome = null;
    for (const sp of this.springPads) { sp.active = false; sp.bounceT = 0; sp.mesh.visible = false; if (sp.model) sp.model.scale.set(1, 1, 1); }
    for (const m of this.jetpackPickups) m.visible = false;
    for (const m of this.boardPickups) m.visible = false;
    this.kirill.setJetpack?.(false); this.kirill.setHoverboard?.(false);
    this.boardSparkT = 0;
    this.darkBannerShown = false; this.darkK = 0; this.forceDark = null; this.skinSparksT = 0;
    this.endSent = false; this.endT = 0; this.shake = 0; this.crashO = null; this.coachX = 0; this.speed = 0; this.endReason = '';
    this.coachCommanded = false; this.squatStarted = false; this.camEnd = 0;
    this.camera.up.set(0, 1, 0);
    this.camTunnel = 0; this.camIron = 0; this.nearMissCd = 0; this.express = false; this.expressLap = 0; this.expressEnd = FINISH_AT;
    this.combo = 0; this.mult = 1;
    this.said = {};
    this.stats = {
      good: 0, bad: 0, burgers: 0, junk: 0, bumps: 0, stumbles: 0, powers: 0, tarpans: 0, whistles: 0, magnets: 0, hearts: 0,
      slides: 0, hops: 0, nearMisses: 0, roofM: 0, maxCombo: 0, water: 0, broccoli: 0, dumbbell: 0, soda: 0, hotdog: 0, burger: 0, shawarma: 0,
      switches: 0, cleanTo: 0, bosses: 0, parries: 0, ironModes: 0, shockwaves: 0, perks: [],
      bridgeGaps: 0, thorOverloads: 0, roofKing: 0,
    };
    this.boss.reset();
    this.world.setDarkness(0);
    this.world.setBiome(null);
    this.world.setSnow?.(!this.reduced && !this.bloomOff);
    this.world.goTo(0, true);
    this.world.station(0, this.park);
    this.boostTrain.visible = false; this.water.visible = false; this.heroBeam.visible = false;
    this.heroLight.intensity = 0; this.actionLight.intensity = 0;
    this.shockRing.visible = false; this.shockT = 0;
    this.trailMesh.visible = false;
    for (let i = 0; i < this.trailN; i++) this.trailPts[i].set(0, 0.4, 0);
    GRADE.ab.value = 0; GRADE.bloom.value = 0.44;
    if (this.fxLife) { this.fxLife.fill(0); this.fxPos.fill(-999); this.fxCol.fill(0); }
    this.kirill.object.rotation.set(0, 0, 0);
    this.kirill.setSkin(this.skin); this.kirill.setIronGlow(false);
    this.kirill.setWeight(START_KG); this.kirill.play('Idle', { fade: 0 });
    this.coach.object.rotation.set(0, 0, 0);
    this.coach.play('Idle', { fade: 0 }); this.coach.object.visible = false;
    this.spawn();
    this.placeHeroes(0);
    this.updateCamera(0, true);
    this.emitWeight(0);
    this.emitWill(true);
    this.emit('boss', { active: false });
    this.emit('perks', []);
    this.emit('biome', null);
    this.ev.progress.d = 0; this.emit('progress', this.ev.progress);
  }

  /** Свисток тренера, Кирило зривається з місця. quick — миттєвий рестарт: камера вже за спиною, без облітання. */
  start(quick = false) {
    if (this.state !== 'idle') return;
    this.state = 'intro'; this.introT = quick ? 0.8 : 0;
    this.coach.object.visible = true; this.coach.play('Run');
    this.coachGap = this.rookieCfg.startCoachGap;
    if (this.rookieCfg.startHearts > 0) {
      this.p.hearts = Math.max(this.p.hearts, this.rookieCfg.startHearts);
      this.emit('heart', { n: this.p.hearts });
    }
    sfx.whistle();
    this.emit('shout', { text: 'КИРИЛЕ!!!' });
  }

  get result() {
    const kg = Math.max(0, Math.round(this.lostKg * 10) / 10);
    const weight = this.lostKg < 0 ? Math.round((START_KG - this.lostKg) * 10) / 10 : Math.round(this.kg * 10) / 10;
    return {
      seed: this.seed, kg, weight,
      distance: Math.round(this.d), durationMs: Math.round(this.time * 1000), station: this.stationReached(),
      express: this.express, lap: this.expressLap + 1, reachedFinish: this.express || this.state === 'finish',
      stats: { ...this.stats, roofM: Math.round(this.stats.roofM), perks: [...this.stats.perks] },
    };
  }
  stationReached() { let i = 0; STATIONS.forEach((s, k) => { if (this.d >= s.at) i = k; }); return i; }

  pause(v) { if (this.paused === v) return; this.paused = v; this.emit('pause', v); }
  setRookie(on) { this.rookie = !!on; this.rookieCfg = rookieConfig(this.rookie); }
  setDailyBonus(on) { this.dailyBonusMult = on ? 1.15 : 1; }
  perkLv(id) { return this.perks instanceof Map ? (this.perks.get(id) || 0) : (this.perks?.has(id) ? 1 : 0); }
  hasSynergy(branch) { return this.buildSynergies?.active?.includes(branch) || false; }
  coachPenFactor() {
    const hv = this.perkLv('heavyArmor');
    const armorK = hv >= 3 ? 0.6 : hv >= 2 ? 0.75 : 1;
    return this.rookieCfg.coachPenK * armorK;
  }
  setTestMode(on) { this.testGodMode = !!on; }
  getPlaytestStats() {
    return {
      d: Math.round(this.d), kg: Math.round(this.lostKg * 10) / 10, lap: this.expressLap,
      biome: this.currentBiome?.id || null, hearts: this.p.hearts, will: Math.round(this.will),
      perks: Object.fromEntries(this.perks.entries()), synergies: [...this.buildSynergies.active],
      virtualDeaths: [...this.virtualDeaths],
    };
  }
  startRunShield(secs = 5) {
    this.p.shieldT = Math.max(this.p.shieldT, secs);
    this.ev.power.kind = 'shield'; this.ev.power.left = 1;
    this.emit('power', this.ev.power);
  }
  setGuidePause(on) {
    this.guidePause = !!on;
    if (this.guidePause) sfx.rumble(0);
    else this.p.invulnT = Math.max(this.p.invulnT, 0.9);
  }
  setSkin(id = 'default') { this.skin = id || 'default'; this.kirill.setSkin(this.skin); }
  setTarpanSponsors(nicks = []) {
    this.tarpanSponsors = [...new Set((Array.isArray(nicks) ? nicks : []).filter(Boolean))];
  }
  debugTriggerWind(dir = 1, ahead = 14) {
    const dVal = dir >= 0 ? 1 : -1;
    const gustD = this.d + Math.max(0, Number(ahead) || 0);
    this.activeWind = { dir: dVal, warnD: this.d - 12, gustD, untilD: gustD + 24 };
    this.windStreaks.visible = true;
    this.windStreaks.position.set(0, 0, -this.d);
    this.obstacles.push({
      kind: 'bridge', lane: 1, d: this.d, dNear: this.d, dFar: gustD + 28,
      solid: false, hit: false, flee: false, slots: [], lights: null, decal: null,
      gusts: [{ d: gustD, dir: dVal, warned: true, fired: false }],
    });
    this.emit('wind', { dir: dVal });
    const targetLane = Math.max(0, Math.min(2, this.p.lane + dVal));
    return { dir: dVal, gustD, targetLane, nextLaneSafe: targetLane !== this.p.lane && this.isLaneSafeAhead(targetLane, gustD, 36) };
  }
  debugPlaceTrainAhead(lane = 2, ahead = 18) {
    const l = Math.max(0, Math.min(2, Math.round(Number(lane) || 0)));
    const dPos = this.d + Math.max(2, Number(ahead) || 18);
    const tpl = this.track?.obstacles?.find((o) => o.kind === 'train' && Array.isArray(o.cars) && o.cars.length > 0 && !o.s);
    const cars = tpl?.cars?.length ? tpl.cars : ['er9_head', { name: 'er9_head', flip: true }];
    const len = consists.layout(this.park, cars).length;
    this.spawnObstacle({ kind: 'train', rake: tpl?.rake || 'erShort', cars, lane: l, d: dPos, len, top: PHYS.ROOF, runnable: false, s: 0 });
    return { lane: l, dNear: dPos, dFar: dPos + len };
  }
  spawnSpringPad(ahead = 16) {
    const slot = this.springPads[0];
    if (!slot) return;
    slot.active = true; slot.used = false; slot.bounceT = 0; slot.lane = this.p.lane; slot.d = this.d + ahead;
    if (slot.model) slot.model.scale.set(1, 1, 1);
    slot.mesh.position.set(LANES[slot.lane], 0, -slot.d); slot.mesh.visible = true;
  }
  spawnSpeedStrip(ahead = 18) {
    const slot = this.speedStrips[0];
    if (!slot) return;
    slot.active = true; slot.used = false; slot.lane = this.p.lane; slot.d = this.d + ahead;
    slot.mesh.position.set(LANES[slot.lane], 0, -slot.d); slot.mesh.visible = true;
  }
  spawnChoiceGate(ahead = 22) {
    const slot = this.choiceGates[0];
    if (!slot) return;
    slot.active = true; slot.used = false; slot.d = this.d + ahead;
    slot.safeLane = 0; slot.riskLane = 2;
    slot.safeMesh.position.set(LANES[0], 0, -slot.d); slot.safeMesh.visible = true;
    slot.riskMesh.position.set(LANES[2], 0, -slot.d); slot.riskMesh.visible = true;
  }
  debugSpawnSpringPad(ahead = 16) { return this.spawnSpringPad(ahead); }
  debugSpawnSpeedStrip(ahead = 18) { return this.spawnSpeedStrip(ahead); }
  debugSpawnChoiceGate(ahead = 22) { return this.spawnChoiceGate(ahead); }
  showBiomePortal(biome, atD) {
    const hex = biome?.lamp || biome?.rim?.[0] || '#00F5D4';
    const num = parseInt(hex.replace('#', ''), 16) || 0x00f5d4;
    this._portalHex = hex;
    for (const m of this.portalNeonMats) {
      m.color.set(hex);
      if (m.emissive) m.emissive.set(hex);
    }
    this.portalVeilMat.color.set(hex);
    const g = this.portalCanvas.getContext('2d');
    g.clearRect(0, 0, 1024, 192);
    g.fillStyle = 'rgba(6, 10, 26, 0.90)';
    g.beginPath(); g.roundRect(6, 6, 1012, 180, 28); g.fill();
    g.strokeStyle = hex; g.lineWidth = 10;
    g.beginPath(); g.roundRect(10, 10, 1004, 172, 24); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#FFD23F'; g.font = '800 38px "Fixel Display", sans-serif';
    g.fillText(`КОЛО ${Math.max(1, this.expressLap)} · ${String(biome?.name || 'Експрес').toUpperCase()}`, 512, 72);
    g.fillStyle = '#EEF1FA'; g.font = '700 34px "Fixel Display", sans-serif';
    g.fillText(String(biome?.mutator || 'Новий біом'), 512, 130);
    this.portalTex.needsUpdate = true;
    this.biomePortal.position.set(0, 0, -atD);
    this.biomePortal.visible = true;
    this.portalState = { d: atD, colorHex: num, crossed: false };
  }
  debugSpawnBridgeGap() {
    this._debugGapHold = true;
    this.bridgeGapRig.visible = true;
    this.bridgeGapRig.position.set(LANES[1], 0, -(this.d + 19));
  }
  debugTriggerBridgeGap() { return this.debugSpawnBridgeGap(); }
  rebuildLightningBolt(seed = null) {
    let s = seed != null ? (seed | 0) : ((Math.random() * 0x7fffffff) | 0);
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0xffffffff; };
    const cPos = this._boltCorePos;
    const hPos = this._boltHaloPos;
    let segIdx = 0;
    const pushMiterQuad = (arr, x0, y0, z0, nx0, ny0, w0, x1, y1, z1, nx1, ny1, w1) => {
      const o = segIdx * 18;
      const ax = x0 - nx0 * w0, ay = y0 - ny0 * w0;
      const bx = x0 + nx0 * w0, by = y0 + ny0 * w0;
      const cx = x1 + nx1 * w1, cy = y1 + ny1 * w1;
      const dxp = x1 - nx1 * w1, dyp = y1 - ny1 * w1;
      arr[o] = ax; arr[o + 1] = ay; arr[o + 2] = z0;
      arr[o + 3] = bx; arr[o + 4] = by; arr[o + 5] = z0;
      arr[o + 6] = cx; arr[o + 7] = cy; arr[o + 8] = z1;
      arr[o + 9] = ax; arr[o + 10] = ay; arr[o + 11] = z0;
      arr[o + 12] = cx; arr[o + 13] = cy; arr[o + 14] = z1;
      arr[o + 15] = dxp; arr[o + 16] = dyp; arr[o + 17] = z1;
    };
    const emitChain = (pts, baseCoreW, endCoreW, baseHaloW, endHaloW, zBias = 0) => {
      const m = pts.length;
      const norms = new Array(m);
      for (let i = 0; i < m; i++) {
        let tx = 0, ty = 0;
        if (i > 0) {
          const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1];
          const l = Math.hypot(dx, dy) || 1;
          tx += dx / l; ty += dy / l;
        }
        if (i < m - 1) {
          const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1];
          const l = Math.hypot(dx, dy) || 1;
          tx += dx / l; ty += dy / l;
        }
        const tl = Math.hypot(tx, ty) || 1;
        norms[i] = [-ty / tl, tx / tl];
      }
      const n = m - 1;
      for (let i = 0; i < n && segIdx < this._boltMaxSegs; i++) {
        const t0 = i / n, t1 = (i + 1) / n;
        const p0 = pts[i], p1 = pts[i + 1];
        const n0 = norms[i], n1 = norms[i + 1];
        const cw0 = baseCoreW + (endCoreW - baseCoreW) * t0;
        const cw1 = baseCoreW + (endCoreW - baseCoreW) * t1;
        const hw0 = baseHaloW + (endHaloW - baseHaloW) * t0;
        const hw1 = baseHaloW + (endHaloW - baseHaloW) * t1;
        pushMiterQuad(cPos, p0[0], p0[1], p0[2] + zBias, n0[0], n0[1], cw0, p1[0], p1[1], p1[2] + zBias, n1[0], n1[1], cw1);
        pushMiterQuad(hPos, p0[0], p0[1], p0[2] + zBias - 0.04, n0[0], n0[1], hw0, p1[0], p1[1], p1[2] + zBias - 0.04, n1[0], n1[1], hw1);
        segIdx++;
      }
    };

    // Main jagged trunk from y=24 down to exact impact point (0, 0.16, 0)
    const trunkSteps = 18;
    const trunk = [];
    for (let i = 0; i <= trunkSteps; i++) {
      const t = i / trunkSteps;
      const y = 24 * (1 - t) + 0.16 * t;
      const envelope = Math.sin(t * Math.PI);
      const x = i === trunkSteps ? 0 : (rnd() * 2 - 1) * (0.28 + 1.15 * envelope) + (i === 0 ? (rnd() * 2 - 1) * 1.4 : 0);
      const z = i === trunkSteps ? 0 : (rnd() * 2 - 1) * 0.22 * envelope;
      trunk.push([x, y, z]);
    }
    emitChain(trunk, 0.068, 0.034, 0.28, 0.14, 0.02);

    // 3 thinner jagged side branches splitting off downward at varied angles
    const branchIndices = [3, 7, 11];
    for (let b = 0; b < branchIndices.length; b++) {
      const start = trunk[branchIndices[b]];
      if (!start) continue;
      const dir = (b % 2 === 0 ? 1 : -1) * (0.65 + rnd() * 0.65);
      const bSteps = 6 + Math.floor(rnd() * 3);
      const bLen = 4.2 + rnd() * 3.8;
      const bPts = [start];
      let bx = start[0], by = start[1], bz = start[2];
      for (let j = 1; j <= bSteps; j++) {
        bx += dir * (0.35 + rnd() * 0.45) + (rnd() * 2 - 1) * 0.22;
        by -= (bLen / bSteps) * (0.8 + rnd() * 0.45);
        if (by < 0.3) by = 0.3;
        bz += (rnd() * 2 - 1) * 0.12;
        bPts.push([bx, by, bz]);
      }
      emitChain(bPts, 0.028, 0.008, 0.13, 0.032, -0.01);
    }

    const verts = segIdx * 6;
    this._boltCoreMesh.geometry.attributes.position.needsUpdate = true;
    this._boltCoreMesh.geometry.setDrawRange(0, verts);
    this._boltHaloMesh.geometry.attributes.position.needsUpdate = true;
    this._boltHaloMesh.geometry.setDrawRange(0, verts);
    this.lightningSkyGlow.position.set(trunk[0][0] * 0.6, 22.8, -0.35);
  }
  debugTriggerLightning(struck = true) {
    this._debugLightHold = true;
    this.lightningRig.visible = true;
    this.lightningRig.position.set(LANES[1], 0, -(this.d + 16));
    this.lightningBolt.visible = !!struck;
    if (struck) {
      this.rebuildLightningBolt(1337);
      this._lightningFlashT = 10;
      this.lightningRing.scale.setScalar(1.38);
      this.lightningRing.material.opacity = 1.0;
      this.lightningRingInner.scale.setScalar(1.5);
      this.lightningRingInner.material.opacity = 0.95;
      this.lightningDisc.scale.setScalar(1.55);
      this.lightningDisc.material.opacity = 0.95;
      this.lightningImpactGlow.material.opacity = 0.92;
      this.lightningSkyGlow.material.opacity = 0.72;
      this._boltCoreMat.opacity = 1.0;
      this._boltHaloMat.opacity = 0.65;
    } else {
      this._lightningFlashT = 0;
      this.lightningRing.scale.setScalar(1.12);
      this.lightningRing.material.opacity = 1.0;
      this.lightningRingInner.scale.setScalar(0.95);
      this.lightningRingInner.material.opacity = 0.9;
      this.lightningDisc.scale.setScalar(1.22);
      this.lightningDisc.material.opacity = 0.85;
      this.lightningImpactGlow.material.opacity = 0.0;
      this.lightningSkyGlow.material.opacity = 0.0;
    }
    this.lightning = { lane: 1, d: this.d + 16, struck: !!struck, flashT: 10 };
  }
  debugSpawnBiomePortal(lap = 1) {
    this._debugPortalHold = true;
    this.expressLap = lap;
    const b = getExpressBiome(lap) || { name: 'Неоновий Київ', mutator: 'Швидкі стрілки', rim: ['#00F5D4'], lamp: '#00F5D4' };
    this.showBiomePortal(b, this.d + 22);
  }
  debugTriggerBiome(lap = 1, { instant = false, showPortal = true } = {}) {
    const targetLap = Math.max(1, Math.floor(Number(lap) || 1));
    this.express = true;
    this.expressLap = targetLap;
    const biome = getExpressBiome(targetLap);
    this.currentBiome = biome;
    if (biome) {
      this.world.setBiome(biome, { instant });
      if (showPortal) {
        this._debugPortalHold = true;
        this.showBiomePortal(biome, this.d + 28);
      }
      this.emit('biome', biome);
    }
    return biome;
  }
  debugTriggerRoofKing() {
    this.roofStreak = 3;
    this.roofKingOn = true;
    this.emit('popup', { text: 'КОРОЛЬ ДАХІВ!', kind: 'power', label: '×1,5 скидання на дахах' });
  }
  debugTriggerBoard(secs = 15) {
    const p = this.p;
    const dur = Math.max(0, Number(secs) || 0);
    p.boardT = dur;
    if (dur > 0) {
      this.kirill.setHoverboard?.(true);
      if (p.ground && p.slideT <= 0 && p.boostT <= 0) this.kirill.playSkateStance?.({ fade: 0.08 });
      this.emit('power', { kind: 'board', left: 1 });
    } else {
      this.boardSparkT = 0;
      this.kirill.setHoverboard?.(false);
      if (p.ground && p.slideT <= 0 && p.boostT <= 0) {
        this.kirill.play(this.speed > 17.5 ? 'Sprint' : 'Run', { fade: 0.14 });
      }
      this.emit('power', { kind: 'board', left: 0 });
    }
    return p.boardT;
  }
  debugSpawnBoardPickup(ahead = 14) {
    this.pickup({ kind: 'board', lane: this.p.lane, d: this.d + ahead, y: 0.42 });
  }
  debugTriggerJetpack(secs = 10) {
    const p = this.p;
    const dur = Math.max(0, Number(secs) || 0);
    p.jetpackT = dur;
    if (dur > 0) {
      p.slideT = 0; p.ground = false; p.invulnT = Math.max(p.invulnT, 0.8);
      this.kirill.setJetpack?.(true);
      this.kirill.playJetpackFlight?.({ fade: 0.08 });
      this.emit('power', { kind: 'jetpack', left: 1 });
    } else {
      this.kirill.setJetpack?.(false);
      if (p.boardT > 0) this.kirill.playSkateStance?.({ fade: 0.12 });
      else if (p.ground && p.slideT <= 0 && p.boostT <= 0) this.kirill.play(this.speed > 17.5 ? 'Sprint' : 'Run', { fade: 0.14 });
      this.emit('power', { kind: 'jetpack', left: 0 });
    }
    return p.jetpackT;
  }
  debugTriggerIron(secs = 10) {
    const p = this.p;
    const dur = Math.max(0, Number(secs) || 0);
    p.ironT = dur;
    if (dur > 0) {
      p.invulnT = Math.max(p.invulnT, 0.5);
      this.kirill.setIronGlow(true);
      this.emit('iron', { on: true });
      this.emitWill(true);
    } else {
      this.kirill.setIronGlow(false);
      this.emit('iron', { on: false });
      this.emitWill(true);
    }
    return p.ironT;
  }
  debugSpawnJetpackPickup(ahead = 14) {
    this.pickup({ kind: 'jetpack', lane: this.p.lane, d: this.d + ahead, y: 1.05 });
  }

  // ---------------------------------------------------------------- керування
  action(a) {
    if (a === 'perk1' || a === 'perk2') { if (this.perkPause) this.choosePerk(a === 'perk1' ? 0 : 1); return; }
    if (a === 'pause') { if (this.state === 'run' && !this.perkPause && !this.guidePause) this.pause(!this.paused); return; }
    const p = this.p;
    if (a === 'jumpUp') { if (!p.ground && p.vy > 0) p.cut = true; return; }
    if (this.state !== 'run' || this.paused || this.perkPause || this.guidePause) return;
    if (a === 'ult') { this.activateIronWill(); return; }
    if (a === 'left' || a === 'right') {
      const dir = a === 'left' ? -1 : 1, to = p.lane + dir;
      if (to < 0 || to > 2) { this.bump(dir, true); return; }
      if (p.boostT <= 0 && p.ironT <= 0 && this.blocked(to)) { this.bump(dir); return; }
      p.laneFrom = p.lane; p.lane = to;
      this.lastSwipeDir = dir; this.lastSwipeAt = this.time;
      if (p.ground && p.slideT <= 0 && p.boostT <= 0 && p.boardT <= 0) this.kirill.play(dir < 0 ? 'StrafeL' : 'StrafeR', { fade: 0.06, timeScale: 1.15 });
      sfx.lane(); vibrate(6);
    } else if (a === 'jump') {
      if (p.boostT > 0) return;
      if (p.ground || p.coyote > 0) this.doJump();
      else if (this.perks.has('doubleJump') && p.airJumps < 1) this.doDoubleJump();
      else p.jumpBuf = JUMP_BUF; // натиснув трохи зарано — стрибне, щойно торкнеться
    } else if (a === 'slide') {
      if (p.boostT > 0) return;
      p.jumpBuf = 0;
      if (this.boss.active) this.boss.tryParry();
      if (p.ground) this.startSlide();
      else { p.vy = Math.min(p.vy, -25); p.airSlide = true; p.cut = false; } // у повітрі — різко вниз і ударна хвиля при торканні
    }
  }

  doJump() {
    const p = this.p;
    p.vy = JUMP_V * heavyK(this.kg); p.ground = false; p.coyote = 0; p.jumpBuf = 0; p.slideT = 0; p.airSlide = false; p.cut = false;
    p.takeoff = p.y;
    this.kirill.play('Jump', { fade: 0.06, timeScale: 1.43 / 0.8 });
    sfx.jump(); vibrate(8);
  }

  doDoubleJump() {
    const p = this.p;
    p.airJumps++;
    const boostK = this.perkLv('doubleJump') >= 2 ? 1.08 : 0.92;
    p.vy = JUMP_V * boostK * heavyK(this.kg); p.jumpBuf = 0; p.slideT = 0; p.airSlide = false; p.cut = false;
    p.takeoff = p.y;
    this.kirill.play('Jump', { fade: 0.04, timeScale: 1.5 });
    this.burst(p.x, p.y + 0.3, -this.d, 0x00f5d4, 14, 3.2, 3.4);
    this.triggerRing(p.x, p.y + 0.1, -this.d, 0x00f5d4);
    sfx.jump(); vibrate([8, 12]);
  }

  startSlide() {
    this.p.slideT = SLIDE_T; this.p.airSlide = false;
    if (this.p.boardT > 0) this.kirill.playSkateTuck?.({ fade: 0.08 });
    else this.kirill.play('Slide', { fade: 0.06, timeScale: 1.3 / (SLIDE_T + 0.12) });
    sfx.slide();
    this.burst(this.p.x, this.p.y + 0.15, -this.d, 0xc8b89a, 8, 2.5, 2.2);
  }

  /** Чи безпечна колія на відрізку [fromD - 4, fromD + aheadM] (включаючи зустрічні потяги). */
  isLaneSafeAhead(lane, fromD = this.d, aheadM = 36) {
    if (lane < 0 || lane > 2) return false;
    const minD = fromD - 4, maxD = fromD + aheadM;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (!o.solid || o.hit || o.flee || o.lane !== lane || o.kind === 'ramp') continue;
      if (o.dFar >= minD && o.dNear <= maxD) return false;
      if (o.s < 0 && o.m <= maxD + 4 && (o.m + o.len / (1 - o.s)) >= minD) return false;
    }
    return true;
  }

  /** Чи стоїть щось у колії на рівні гравця просто зараз (для бокового удару). */
  blocked(lane) {
    const d = this.d, p = this.p;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.lane !== lane || o.hit || o.flee || !o.solid || d + 0.4 < o.dNear || d - 0.4 > o.dFar) continue;
      if (o.kind === 'beam') { if (p.slideT <= 0) return true; continue; }
      const top = this.topAt(o, d);
      if (isSideBlockedByTop(top, p.y, o.kind === 'train' ? 0.75 : 0.45)) return true;
    }
    return false;
  }

  /** Боком об состав чи об край: тренер ближче, Кирила відкидає назад у свою колію. */
  bump(dir, wall = false) {
    const p = this.p;
    if (p.invulnT > 0) return;
    this.coachGap -= (wall ? 2.5 : 6.0) * this.coachPenFactor(); this.stats.bumps++;
    p.invulnT = 0.45; this.shake = 0.3; p.vx -= dir * 9;
    this.breakCombo();
    this.kirill.play(dir < 0 ? 'StrafeR' : 'StrafeL', { fade: 0.05, timeScale: 1.4 });
    sfx.bump(); vibrate(40);
    this.emit('bump', { dir });
    this.say('stumble');
    if (this.coachGap <= 1.2) this.caught();
  }

  /** Спіткнувся об низьку перешкоду: втратив швидкість, тренер наздоганяє. */
  stumble(o) {
    const p = this.p;
    if (p.invulnT > 0) return;
    if (p.shieldT > 0) { this.saveByShield(o); return; }
    o.hit = true; p.invulnT = 0.9; p.stumbleT = 0.55; p.speedK = 0.42; this.shake = 0.45;
    this.coachGap -= 5.5 * this.coachPenFactor(); this.stats.stumbles++;
    this.breakCombo();
    this.kirill.play('StrafeL', { fade: 0.05, timeScale: 0.9 });
    sfx.bump(); vibrate([50, 30, 50]);
    this.emit('stumble', { kind: o.kind });
    this.emit('popup', { text: 'Спіткнувся!', kind: 'bad' });
    this.say('stumble');
    if (this.coachGap <= 1.2) this.caught();
  }

  saveByShield(o) {
    const p = this.p;
    p.shieldT = 0; o.hit = true; p.invulnT = 1.2; this.shake = 0.4;
    sfx.bump(); vibrate([30, 30, 30]);
    this.ev.power.kind = 'shield'; this.ev.power.left = 0; this.emit('power', this.ev.power);
    this.emit('saved', {});
  }

  breakCombo() { if (this.combo >= 8) this.emit('combo', { n: 0, mult: 1, lost: this.combo }); this.combo = 0; this.mult = 1; }

  say(id) { if (this.said[id] && id !== 'station') return; this.said[id] = true; this.emit('say', { id }); }

  // ---------------------------------------------------------------- траса на сцені
  cleared(a, b) { for (const c of this.clears) if (a < c[1] && b > c[0]) return true; return false; }

  spawn() {
    const d = this.d, ord = this.spawnOrder;
    while (this.oi < ord.length && ord[this.oi].appear <= d) {
      const o = ord[this.oi++];
      const pass = o.s ? o.len / (1 - o.s) : o.len;
      const bossSkip = this.boss?.active && o.kind !== 'tunnel' && o.kind !== 'bridge' && o.d < d + 170;
      if (bossSkip || (o.kind !== 'tunnel' && o.kind !== 'bridge' && this.cleared(o.d - 1, o.d + pass + 1)) || o.d + pass < d - 5) continue;
      this.spawnObstacle(o);
    }
    const its = this.track.items;
    while (this.ii < its.length && its[this.ii].d < d + 130) {
      const it = its[this.ii++];
      if (it.d > d - 2) this.pickup(it);
    }
    const evs = this.track.events;
    while (this.ei < evs.length && evs[this.ei].d <= d) this.emit('event', evs[this.ei++]);
  }

  spawnObstacle(o) {
    const a = { o, kind: o.kind, lane: o.lane, m: o.d, s: o.s, len: o.len, top: o.top, runnable: o.runnable, dNear: o.d, dFar: o.d + o.len,
      slots: [], hit: false, flee: false, fleeT: 0, solid: true, decal: null, to: o.to, crossed: false, lights: null };
    if (o.kind === 'train') {
      const L = consists.layout(this.park, o.cars);
      for (const c of L.cars) {
        const idx = this.pools[c.name]?.take() ?? null;
        if (idx === null) { console.warn('пул вичерпано', c.name); continue; } // колізія лишається: краще без кількох вагонів, ніж невидима стіна
        a.slots.push({ name: c.name, idx, dz: -c.z, flip: c.flip });
      }
      if (o.s < 0 && this.headlightFree.length >= 2) a.lights = [this.headlightFree.pop(), this.headlightFree.pop()];
      // по глухому не бігають: зіткнення за справжньою висотою, інакше з даху Кирило «проходив» крізь кузов
      if (!o.runnable) for (const c of L.cars) a.top = Math.max(a.top, this.heights[c.name] ?? 0);
    } else if (o.kind === 'ramp') this.slot(a, 'ramp', 3.5);
    else if (o.kind === 'barrier') { this.slot(a, 'barrier_post', 0); this.slot(a, 'barrier_arm', 0); }
    else if (SMALL[o.kind]) this.slot(a, SMALL[o.kind], o.kind === 'cart' ? 1.2 : o.kind === 'signal' ? 0.35 : o.kind === 'buffer' ? 0 : 0.2);
    else if (o.kind === 'switch') { a.solid = false; a.decal = this.decals.find((m) => !m.visible) || null; if (a.decal) a.decal.visible = true; }
    else if (o.kind === 'tunnel') {
      a.solid = false; this.slot(a, 'tunnel_portal', 0);
      for (let z = 0; z < o.len; z += 10) this.slot(a, 'tunnel_tube', z);
    } else if (o.kind === 'bridge') {
      a.solid = false;
      for (let z = 0; z <= o.len; z += 10) this.slot(a, 'bridge_truss', z);
      const dir1 = (Math.floor(o.d) % 2 === 0) ? 1 : -1;
      a.gusts = [
        { d: o.d + 24, dir: dir1, warned: false, fired: false },
        { d: o.d + Math.min(o.len - 16, 62), dir: -dir1, warned: false, fired: false },
      ];
      a.gap = { d: o.d + Math.round(o.len * 0.52), lane: 1, rampUsed: false, resolved: false };
      this.water.visible = true; this.waterFor = a;
    }
    this.obstacles.push(a);
    this.placeObstacle(a);
    for (const s of a.slots) this.pools[s.name].object.visible = true;
  }

  slot(a, name, dz) { const idx = this.pools[name].take(); if (idx !== null) a.slots.push({ name, idx, dz, flip: false }); }

  placeObstacle(a) {
    const x = LANES[a.lane];
    if (a.kind === 'tunnel' || a.kind === 'bridge') { for (const s of a.slots) this.pools[s.name].set(s.idx, 0, 0, -(a.dNear + s.dz)); return; }
    if (a.kind === 'barrier') { // стріла опускається, коли Кирило наближається (з 45 до 18 м)
      const k = MathUtils.clamp((a.dNear - this.d - 18) / 27, 0, 1), ang = this.reduced ? 0 : k * 1.45;
      this.pools.barrier_post.set(a.slots[0].idx, x - 1.55, 0, -a.dNear);
      if (a.slots[1]) this.pools.barrier_arm.set(a.slots[1].idx, x - 1.55, 1.1, -a.dNear - 0.2, 0, 1, 0, a.hit ? 1.2 : ang);
      return;
    }
    if (a.kind === 'switch') { if (a.decal) { a.decal.position.set(x, 0, -a.dNear); a.decal.scale.x = a.to > a.lane ? 1 : -1; } return; }
    const rot = a.s < 0 || a.kind === 'cart' ? Math.PI : 0;
    for (const s of a.slots) {
      const yaw = (s.flip ? Math.PI : 0) + (a.kind === 'train' ? 0 : rot);
      this.pools[s.name].set(s.idx, x, 0, -(a.dNear + s.dz), yaw);
    }
    if (a.lights) {
      a.lights[0].visible = a.lights[1].visible = true;
      a.lights[0].position.set(x - 0.72, 1.55, -a.dNear + 0.35);
      a.lights[1].position.set(x + 0.72, 1.55, -a.dNear + 0.35);
      const sc = 2.4 + (this.darkK || 0) * 2.4;
      a.lights[0].scale.setScalar(sc);
      a.lights[1].scale.setScalar(sc);
    }
  }
  freeObstacle(a) {
    for (const s of a.slots) { const pl = this.pools[s.name]; pl.release(s.idx); if (!pl.used) pl.object.visible = false; }
    a.slots.length = 0;
    if (a.lights) { for (const sp of a.lights) { sp.visible = false; this.headlightFree.push(sp); } a.lights = null; }
    if (a.decal) { a.decal.visible = false; a.decal = null; }
    if (this.waterFor === a) { this.water.visible = false; this.waterFor = null; }
  }

  pickup(it) {
    const def = ITEMS[it.kind];
    if (!def) return;
    if (def.custom) {
      const poolArr = it.kind === 'jetpack' ? this.jetpackPickups : this.boardPickups;
      const idx = poolArr.findIndex((m) => !m.visible);
      if (idx < 0) return;
      poolArr[idx].visible = true;
      this.pickups.push({ kind: it.kind, lane: it.lane, d: it.d, y: it.y, idx, custom: true, taken: false, spin: (it.d * 1.7) % 6.28, good: false, power: def.power, fly: 0, fx: 0, fy: 0, fz: 0 });
      return;
    }
    const pool = this.itemPools[it.kind];
    const idx = pool.take(); if (idx === null) return;
    this.pickups.push({ kind: it.kind, lane: it.lane, d: it.d, y: it.y, idx, taken: false, spin: (it.d * 1.7) % 6.28, good: !!def.good, power: def.power, fly: 0, fx: 0, fy: 0, fz: 0 });
  }
  freePickup(p) {
    if (p.custom) {
      const arr = p.kind === 'jetpack' ? this.jetpackPickups : this.boardPickups;
      if (arr[p.idx]) arr[p.idx].visible = false;
      return;
    }
    this.itemPools[p.kind].release(p.idx);
  }

  topAt(o, d) {
    if (o.kind === 'ramp') return ROOF * MathUtils.clamp((d - o.dNear) / 7, 0, 1);
    if (o.kind === 'train' && !o.runnable) { // верх вагона під Кирилом: секція 2ТЕ116 3,8, а цистерна за нею 4,5
      const x = d - o.dNear;
      for (const s of o.slots) if (Math.abs(x - s.dz) <= this.lens[s.name] / 2 + 0.3) return this.heights[s.name] ?? o.top;
    }
    return o.top;
  }

  groundAt(lane, d, y, prevY = y) {
    let g = 0;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const isTrain = o.kind === 'train';
      if (o.lane !== lane || o.hit || o.flee || !o.solid || (!o.runnable && !isTrain)) continue;
      const nearPad = isTrain ? 0.65 : 0.3;
      const farPad = isTrain ? 0.55 : 0.3;
      if (d < o.dNear - nearPad || d > o.dFar + farPad) continue;
      const top = this.topAt(o, d);
      const margin = isTrain ? 0.85 : 0.65;
      if ((o.kind === 'ramp' || canLandOnTrain(top, y, prevY, margin)) && top > g) g = top; // на рампу й на будь-який поїзд з даху / подвійного стрибка
    }
    return g;
  }

  // ---------------------------------------------------------------- кадр
  frame(dt, render = true) {
    dt = Math.min(dt, 1 / 20);
    if (!this.paused && !this.perkPause && !this.guidePause) {
      if (this.hitStop > 0) {
        this.hitStop = Math.max(0, this.hitStop - dt);
        this.updateFx(dt * 0.25);
        this.updateShockAndTrail(dt * 0.25);
        this.updateCamera(dt * 0.2);
      } else {
        let slowK = 1;
        if (this.state === 'dead' && !this.reduced) {
          if (this.endReason === 'coach') {
            slowK = this.endT < 0.52 ? 0.22 : this.endT < 1.15 ? MathUtils.lerp(0.22, 0.78, (this.endT - 0.52) / 0.63) : 0.82;
          } else {
            slowK = this.endT < 0.55 ? 0.20 : 0.38;
          }
        }
        if (this.slowMoT > 0) {
          this.slowMoT = Math.max(0, this.slowMoT - dt);
          if (!this.reduced) slowK *= this.slowMoScale;
        }
        const simDt = dt * slowK;
        if (this.state === 'intro') this.updateIntro(simDt);
        else if (this.state === 'run') this.updateRun(simDt);
        else if (this.state === 'dead' || this.state === 'finish') this.updateEnd(dt, simDt);
        this.kirill.update(simDt); this.kirill.updateProps?.(); this.coach.update(simDt); this.coach.updateProps?.();
        this.animatePickups(simDt);
        this.updateFx(simDt);
        this.updateShockAndTrail(simDt);
        this.world.update(simDt, -this.d, this.camera);
        this.updateCamera(dt);
      }
    }
    if (!render) return;
    const still = this.paused || this.perkPause || this.guidePause || (this.endSent && this.endT > 3.4);
    if (!still || !this.pausedDrawn) this.draw();
    this.pausedDrawn = still;
    this.adaptQuality(dt);
  }

  updateIntro(dt) {
    this.introT += dt;
    if (this.introT > 0.35 && this.kirill.current !== this.kirill.actions.Run) this.kirill.play('Run', { fade: 0.25 });
    if (this.introT > 0.35) this.d += speedAt(0) * Math.min(1, (this.introT - 0.35) / 0.7) * dt;
    this.coachGap = MathUtils.lerp(this.rookieCfg.startCoachGap, this.rookieCfg.introEndGap, Math.min(1, this.introT / 1.2));
    this.placeHeroes(dt);
    if (this.introT > 1.05) { this.state = 'run'; this.emit('run'); this.say('start'); }
  }

  updateRun(dt) {
    const p = this.p;
    const boost = p.boostT > 0;
    const expDiff = expressDifficulty(this.expressLap, this.d);
    const rookieSpd = this.express ? this.rookieCfg.expressSpeedK : this.rookieCfg.speedK;
    const vNom = speedAt(this.d) * expDiff.speedDiffK * rookieSpd * (this.overdriveSpeed || 1);
    if (p.stumbleT > 0) p.stumbleT -= dt; else p.speedK += (1 - p.speedK) * Math.min(1, dt * 2.4);
    if (this.surgeT > 0) {
      this.surgeT = Math.max(0, this.surgeT - dt);
      if (this.surgeT === 0) this.surgeSpeed = 1;
    }
    const v = Math.min(48, vNom * p.speedK * (this.surgeSpeed || 1) * (boost ? BOOST_K : p.jetpackT > 0 ? 1.38 : p.ironT > 0 ? 1.15 : 1));
    this.speed = v;
    this.time += dt;
    const prevD = this.d;
    this.d += v * dt;
    const d = this.d;

    // перешкоди, що рухаються (у просторі гравця) або тікають від свистка
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.flee) { o.fleeT += dt; const dd = (v + 6 + 30 * o.fleeT) * dt; o.dNear += dd; o.dFar += dd; this.placeObstacle(o); }
      else if (o.s) { o.dNear = o.m + (d - o.m) * o.s; o.dFar = o.dNear + o.len; this.placeObstacle(o); }
      else if (o.kind === 'barrier' && o.dNear - d < 50) this.placeObstacle(o);
    }

    // колія: «пружина» з критичним згасанням — розгін, інерція, без лінійного ривка.
    // Точний розв'язок, а не крок Ейлера: при w·dt > 1 (20–30 кадрів/с на слабкому ноутбуці) Ейлер розходився,
    // Кирило з камерою летіли за колію й назад.
    const laneWMult = p.boardT > 0 && this.perkLv('hoverMaster') >= 2 ? 1.28 : p.boardT > 0 ? 1.14 : 1;
    const w = PHYS.LANE_W * heavyK(this.kg) * laneWMult, e = p.x - LANES[p.lane], c = p.vx + w * e, ex = Math.exp(-w * dt);
    p.x = LANES[p.lane] + (e + c * dt) * ex;
    p.vx = (p.vx - w * c * dt) * ex;

    // вертикаль: політ на турбо-ранці АБО звичайна фізика з анти-тунелем prevY
    const lane = p.lane;
    const prevY = p.y;
    if (p.jetpackT > 0) {
      p.y += (JETPACK_Y - p.y) * Math.min(1, dt * 6);
      p.vy = 0; p.ground = false; p.slideT = 0;
    } else if (!p.ground) {
      p.vy -= G * dt; p.y += p.vy * dt;
      if (p.cut && p.vy > PHYS.SHORT_VY && p.y - p.takeoff >= PHYS.SHORT_AT) { p.vy = PHYS.SHORT_VY; p.cut = false; } // коротке натискання — нижчий стрибок
    }
    const ground = p.jetpackT > 0 ? JETPACK_Y : boost ? ROOF : this.groundAt(lane, d, p.y, prevY);
    if (p.y <= ground) {
      const wasAir = !p.ground, impact = -p.vy;
      p.y = ground; p.vy = 0; p.ground = true; p.airJumps = 0;
      if (wasAir) {
        p.landK = Math.min(1, impact / 22);
        if (impact > 8) { sfx.land(Math.min(1, impact / 20)); vibrate(10); this.burst(p.x, p.y + 0.1, -d, 0xc8b89a, 8, 2.8, 2.6); }
        if (p.airSlide && impact > 15) this.shockwave();
        if (p.jumpBuf > 0) this.doJump();
        else if (p.airSlide) this.startSlide();
        else if (p.boostT <= 0) {
          if (p.boardT > 0) this.kirill.playSkateStance?.({ fade: 0.12 });
          else this.kirill.play(v > 17.5 ? 'Sprint' : 'Run', { fade: 0.14 });
        }
      }
    } else if (p.ground && p.y > ground + 0.05) { p.ground = false; p.vy = 0; p.coyote = COYOTE; p.cut = false; p.takeoff = p.y; }
    if (p.coyote > 0) p.coyote -= dt;
    if (p.jumpBuf > 0) p.jumpBuf -= dt;
    if (p.landK > 0) p.landK = Math.max(0, p.landK - dt * 5);
    if (p.slideT > 0) {
      p.slideT -= dt;
      if (p.slideT <= 0) {
        if (p.boardT > 0) this.kirill.playSkateStance?.({ fade: 0.14 });
        else this.kirill.play(v > 17.5 ? 'Sprint' : 'Run', { fade: 0.18 });
      }
    }
    p.onRoof = p.ground && p.y > ROOF - 0.2;
    if (p.onRoof && !boost) this.stats.roofM += v * dt;

    const k = this.kirill;
    if (p.jetpackT > 0) {
      if (k.current !== k.actions.Jump) k.playJetpackFlight?.({ fade: 0.1 });
    } else if (p.boardT <= 0) {
      if (p.ground && p.slideT <= 0 && !boost && (k.current === k.actions.Run || k.current === k.actions.Sprint)) {
        k.play(v > 17.5 ? 'Sprint' : 'Run', { restart: false, fade: 0.3 });
        if (k.current) k.current.timeScale = MathUtils.clamp(v / (v > 17.5 ? 19 : 12.5), 0.6, 1.25);
      }
      if (p.ground && (k.current === k.actions.StrafeL || k.current === k.actions.StrafeR) && !k.current.isRunning()) k.play(v > 17.5 ? 'Sprint' : 'Run', { fade: 0.12 });
    } else if (p.ground && !boost) {
      if (p.slideT > 0 && k.current === k.actions.Slide) k.playSkateTuck?.({ fade: 0.08 });
      else if (p.slideT <= 0 && (k.current === k.actions.Run || k.current === k.actions.Sprint || k.current === k.actions.StrafeL || k.current === k.actions.StrafeR || k.current === k.actions.Slide)) {
        k.playSkateStance?.({ fade: 0.1 });
      }
    }
    if (p.invulnT > 0) p.invulnT -= dt;
    const pw = this.ev.power;
    if (p.shieldT > 0) { p.shieldT -= dt; pw.kind = 'shield'; pw.left = Math.max(0, p.shieldT / SHIELD_T); this.emit('power', pw); }
    if (p.magnetT > 0) { p.magnetT -= dt; pw.kind = 'magnet'; pw.left = Math.max(0, p.magnetT / MAGNET_T); this.emit('power', pw); }
    if (p.jetpackT > 0) {
      p.jetpackT -= dt; pw.kind = 'jetpack'; pw.left = Math.max(0, Math.min(1, p.jetpackT / JETPACK_T)); this.emit('power', pw);
      if (!this.reduced) this.burst(p.x + (Math.random() - 0.5) * 0.45, p.y + 0.1, -d + 0.3, Math.random() < 0.5 ? 0x00f5d4 : 0xffd23f, 2, 1.4, 2.0);
      if (p.jetpackT <= 0) {
        p.jetpackT = 0; p.ground = false; p.vy = -2; p.invulnT = Math.max(p.invulnT, 1.2);
        this.kirill.setJetpack?.(false);
        this.emit('power', { kind: 'jetpack', left: 0 });
        this.emit('popup', { text: 'М’ЯКА ПОСАДКА!', kind: 'good' });
      }
    }
    if (p.boardT > 0) {
      const maxBoard = BOARD_BASE_T + this.perkLv('hoverMaster') * 3;
      p.boardT -= dt; pw.kind = 'board'; pw.left = Math.max(0, p.boardT / maxBoard); this.emit('power', pw);
      // Грайнд-іскри з-під задніх коліс рейкового скейту (~11 Гц для 60 fps на Intel HD 520)
      if (!this.reduced && p.ground && this.state === 'run') {
        this.boardSparkT = (this.boardSparkT || 0) - dt;
        if (this.boardSparkT <= 0) {
          this.boardSparkT = SKATE_SPARK_INTERVAL;
          const side = Math.random() < 0.5 ? -0.22 : 0.22;
          this.burst(p.x + side, p.y + 0.04, -d + 0.62, Math.random() < 0.55 ? 0xffd23f : 0x00f5d4, 2, 1.25, 1.35);
        }
      }
      if (p.boardT <= 0) {
        p.boardT = 0;
        this.boardSparkT = 0;
        this.kirill.setHoverboard?.(false);
        if (p.ground && p.slideT <= 0 && !boost) this.kirill.play(v > 17.5 ? 'Sprint' : 'Run', { fade: 0.14 });
        this.emit('power', { kind: 'board', left: 0 });
      }
    }
    if (this.ironLockoutT > 0) { this.ironLockoutT = Math.max(0, this.ironLockoutT - dt); if (this.ironLockoutT === 0) this.emitWill(true); }
    if (boost) {
      p.boostT -= dt; pw.kind = 'boost'; pw.left = Math.max(0, p.boostT / BOOST_T); this.emit('power', pw);
      const spC = this.skin === 'tarpan_night' ? (Math.random() < 0.5 ? 0xffd23f : 0xff5544) : (Math.random() < 0.5 ? 0xffd23f : 0xff9f43);
      if (!this.reduced) this.burst(p.x + (Math.random() < 0.5 ? -0.7 : 0.7), ROOF - 0.1, -d + 1.5, spC, 2, 1.8, 2.0);
      if (p.boostT <= 0) this.endBoost();
    }
    if (p.ironT > 0) {
      p.ironT = Math.max(0, p.ironT - dt);
      this.emitWill(true);
      if (!this.reduced) this.burst(p.x + (Math.random() - 0.5) * 0.6, p.y + 1.0, -d + 0.4, 0x00f5d4, 2, 2.2, 2.2);
      if (p.ironT <= 0) {
        const tune = ironWillTuning(this.expressLap, this.perkLv('ironCore'));
        this.ironLockoutT = tune.lockoutSec;
        if (this.perkLv('ironCore') >= 2) this.shockwave();
        this.kirill.setIronGlow(false); this.emit('iron', { on: false }); this.emitWill(true);
      }
    } else if (!this.reduced && (this.skin === 'neon' || this.skin === 'gold')) {
      this.skinSparksT -= dt;
      if (this.skinSparksT <= 0) {
        this.skinSparksT = 0.12;
        this.burst(p.x, p.y + 0.25, -d + 0.3, this.skin === 'neon' ? 0x00f5d4 : 0xffd23f, 2, 1.4, 1.6);
      }
    }

    // «Сліпий перегін»: темрява + ліхтар Кирила перед Києвом (1780..2040 м) та періодично в Експресі (ніколи не накладається на боса)
    const wantDark = this.forceDark !== null
      ? !!this.forceDark
      : (!this.boss.active && ((d >= 1780 && d <= 2040) || (this.express && (d % 900) >= 420 && (d % 900) <= 640)));
    this.darkK = MathUtils.clamp(this.darkK + (wantDark ? 1 : -1) * dt * 2.2, 0, 1);
    this.world.setDarkness(this.darkK);
    if (wantDark && !this.darkBannerShown && this.forceDark === null) {
      this.darkBannerShown = true;
      this.emit('event', { id: 'stall', title: 'СЛІПИЙ ПЕРЕГІН', text: 'Світло згасло — орієнтуйся по ліхтарю й фарах!' });
    }
    this.heroBeam.visible = this.darkK > 0.03;
    if (this.heroBeam.visible) {
      this.heroBeam.position.set(p.x, p.y + 0.12, -d);
      this.heroBeam.material.opacity = this.darkK * (this.skin === 'tarpan_night' ? 0.92 : 0.72);
    }

    // Періодичні різдвяні подарунки на вільній колії (Тільки WINTER)
    if (WINTER && !this.boss.active && d >= this.nextGiftD - 45) {
      const targetD = this.nextGiftD;
      const lane = [1, 0, 2].find((l) => !this.obstacles.some((o) => o.solid && o.lane === l && o.dFar > targetD - 3 && o.dNear < targetD + 3)) ?? 1;
      this.pickup({ kind: 'gift', lane, d: targetD, y: 1.05 });
      this.nextGiftD += 420;
    }

    // Нові механіки руху: Турбо-ранець (повітря), Рейковий скейт (земля), Пружинна панель (супер-стрибок)
    if (!this.boss.active && d >= this.nextJetpackD - 60) {
      const targetD = this.nextJetpackD;
      const lane = [1, 2, 0].find((l) => !this.obstacles.some((o) => o.solid && o.lane === l && o.dFar > targetD - 4 && o.dNear < targetD + 4)) ?? 1;
      this.pickup({ kind: 'jetpack', lane, d: targetD, y: 1.25 });
      const jb = this.currentBiome?.jetpackBonus || 1;
      this.nextJetpackD += Math.round(780 / jb);
    }
    if (!this.boss.active && d >= this.nextBoardD - 60) {
      const targetD = this.nextBoardD;
      const lane = [0, 2, 1].find((l) => !this.obstacles.some((o) => o.solid && o.lane === l && o.dFar > targetD - 4 && o.dNear < targetD + 4)) ?? 0;
      this.pickup({ kind: 'board', lane, d: targetD, y: 0.35 });
      this.nextBoardD += 560;
    }
    if (!this.boss.active && d >= this.nextSpringD - 80) {
      const slot = this.springPads.find((s) => !s.active);
      if (slot) {
        const targetD = this.nextSpringD;
        const lane = [1, 0, 2].find((l) => !this.obstacles.some((o) => o.solid && o.lane === l && o.dFar > targetD - 4 && o.dNear < targetD + 4)) ?? 1;
        slot.active = true; slot.used = false; slot.bounceT = 0; slot.lane = lane; slot.d = targetD;
        if (slot.model) slot.model.scale.set(1, 1, 1);
        slot.mesh.position.set(LANES[lane], 0, -targetD); slot.mesh.visible = true;
      }
      const sb = this.currentBiome?.springBonus || 1;
      this.nextSpringD += Math.round(360 / sb);
    }
    let springAnyActive = false;
    for (let i = 0; i < this.springPads.length; i++) {
      const sp = this.springPads[i];
      if (!sp.active) continue;
      if (sp.d < d - 10) { sp.active = false; sp.bounceT = 0; sp.mesh.visible = false; if (sp.model) sp.model.scale.set(1, 1, 1); continue; }
      springAnyActive = true;
      if (sp.bounceT > 0) {
        sp.bounceT = Math.max(0, sp.bounceT - dt);
        if (sp.model && !this.reduced) {
          const u = 1 - sp.bounceT / 0.55;
          sp.model.scale.y = 1 + Math.sin(u * Math.PI * 2.5) * 0.65 * Math.exp(-u * 4.5);
        } else if (sp.model) {
          sp.model.scale.y = 1;
        }
      } else if (sp.model && sp.model.scale.y !== 1) {
        sp.model.scale.y = 1;
      }
      if (!sp.used && p.jetpackT <= 0 && p.boostT <= 0 && didCrossTrigger(prevD, d, sp.d, 1.55, 1.0) && Math.abs(LANES[sp.lane] - p.x) < 1.25 && p.y < 1.15) {
        sp.used = true; sp.bounceT = 0.55;
        p.y = Math.max(p.y, ground + 0.16);
        p.vy = 19.8; p.ground = false; p.airJumps = 0; p.slideT = 0; p.airSlide = false; p.coyote = 0; p.jumpBuf = 0; p.cut = false; p.takeoff = p.y;
        this.kirill.play('Jump', { fade: 0.06, timeScale: 1.43 / 0.8 });
        sfx.jump(); vibrate([16, 22]);
        this.burst(LANES[sp.lane], 0.35, -sp.d, 0x00f5d4, 22, 4.6, 5.2);
        this.triggerRing(LANES[sp.lane], 0.12, -sp.d, 0xffd23f);
        this.addWill(8);
        this.emit('popup', { text: 'ПРУЖИНА!', kind: 'power', label: 'стрибок на дах' });
      }
    }
    if (springAnyActive && !this.reduced) {
      const sPulse = 2.0 + Math.sin(this.time * 7.5) * 0.65;
      const gPulse = 1.9 + Math.cos(this.time * 7.5) * 0.55;
      for (const m of this.springGlowMats) if (m.emissive) m.emissiveIntensity = sPulse;
      for (const m of this.springGoldMats) if (m.emissive) m.emissiveIntensity = gPulse;
    }

    // Боковий вітер на мостах: довге попередження (46 м), пір’ясті стрічки, чесний sway при зайнятій колії попереду
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.kind !== 'bridge' || !o.gusts) continue;
      for (const g of o.gusts) {
        if (!g.warned && d >= g.d - 46 && d <= g.d + 8) {
          g.warned = true;
          this.activeWind = { dir: g.dir, warnD: g.d - 46, gustD: g.d, untilD: g.d + 10 };
          sfx.wind();
          this.emit('wind', { dir: g.dir });
        }
        if (!g.fired && d >= g.d) {
          g.fired = true;
          const targetLane = Math.max(0, Math.min(2, p.lane + g.dir));
          const nextLaneSafe = targetLane !== p.lane && this.isLaneSafeAhead(targetLane, d, 36);
          const ownLaneSafe = this.isLaneSafeAhead(p.lane, d, 14);
          const res = resolveBridgeWind({
            windDir: g.dir,
            playerLane: p.lane,
            lastSwipeDir: this.lastSwipeDir,
            swipeAge: this.time - this.lastSwipeAt,
            slideT: p.slideT,
            ironT: p.ironT,
            jetpackT: p.jetpackT,
            boardT: p.boardT,
            shieldT: p.shieldT,
            nextLaneSafe,
          });
          if (res.outcome === 'slipstream') {
            this.addKg(-res.kgBonus, true);
            this.addWill(res.willBonus);
            sfx.power();
            this.burst(p.x, p.y + 1.1, -d, 0x00f5d4, 20, 4.5, 4);
            this.emit('popup', { text: 'ПОПУТНИЙ ПОРИВ!', kind: 'power', label: '−2,5 кг · +12 Волі' });
          } else if (res.outcome === 'pushed' && res.nextLane !== p.lane && !this.blocked(res.nextLane)) {
            const changing = Math.abs(p.x - LANES[p.lane]) > 0.35;
            if (!changing || ownLaneSafe) {
              p.laneFrom = p.lane; p.lane = res.nextLane; p.vx += g.dir * 3.2;
              this.shake = Math.max(this.shake, 0.22); vibrate(16);
              this.emit('popup', { text: 'ПОРИВ ВІТРУ!', kind: 'bad', label: 'здуло на сусідню колію' });
            } else {
              p.vx += g.dir * 1.2;
              this.shake = Math.max(this.shake, 0.16); vibrate(10);
              this.emit('popup', { text: 'БОКОВИЙ ВІТЕР', kind: 'bad', label: 'ТРИМАЙСЯ!' });
            }
          } else if (res.outcome === 'sway' || res.outcome === 'pushed') {
            p.vx += g.dir * (ownLaneSafe ? 2.2 : 1.0);
            this.shake = Math.max(this.shake, 0.2); vibrate(12);
            this.emit('popup', { text: 'БОКОВИЙ ВІТЕР', kind: 'bad', label: 'ТРИМАЙСЯ!' });
          }
        }
      }
    }
    if (this.activeWind) {
      const aw = this.activeWind;
      if (d > aw.untilD) {
        this.activeWind = null;
        this.windStreaks.visible = false;
        this.emit('wind', null);
      } else {
        const warnD = aw.warnD ?? (aw.untilD - 56);
        const gustD = aw.gustD ?? (aw.untilD - 10);
        const rampIn = d < gustD ? MathUtils.clamp((d - warnD) / Math.max(1, gustD - warnD), 0.38, 1) : 1;
        const fadeOut = d > gustD ? MathUtils.clamp((aw.untilD - d) / Math.max(1, aw.untilD - gustD), 0, 1) : 1;
        const envelope = Math.min(rampIn, fadeOut);
        this.windStreaks.visible = true;
        this.windStreaks.position.set(0, 0, -d);
        const dir = aw.dir;
        const ch = this.windStreaks.children;
        for (let i = 0; i < ch.length; i++) {
          const s = ch[i];
          const meta = this.windRibbonMeta[i];
          const phase = ((this.time * meta.speed + meta.offset) % 22) - 11;
          s.position.x = phase * dir;
          s.position.y = meta.baseY + Math.sin(this.time * 2.8 + i) * 0.16;
          s.rotation.z = meta.tilt * dir;
          meta.mat.opacity = meta.baseOp * envelope;
        }
      }
    }

    // Турбо-рейки: світлові шеврони прискорення
    if (!this.boss.active && d >= this.nextStripD - 80) {
      const slot = this.speedStrips.find((s) => !s.active);
      const targetD = this.nextStripD;
      const inTun = this.obstacles.some((o) => o.kind === 'tunnel' && targetD >= o.dNear - 10 && targetD <= o.dFar + 10);
      if (slot && !inTun) {
        const lane = [1, 2, 0].find((l) => !this.obstacles.some((o) => o.solid && o.lane === l && o.dFar > targetD - 5 && o.dNear < targetD + 6)) ?? 1;
        slot.active = true; slot.used = false; slot.lane = lane; slot.d = targetD;
        slot.mesh.position.set(LANES[lane], 0, -targetD); slot.mesh.visible = true;
      }
      this.nextStripD += 390;
    }
    let stripAnyActive = false;
    for (let i = 0; i < this.speedStrips.length; i++) {
      const st = this.speedStrips[i];
      if (!st.active) continue;
      if (st.d < d - 12) { st.active = false; st.mesh.visible = false; continue; }
      stripAnyActive = true;
      if (!st.used && p.jetpackT <= 0 && didCrossTrigger(prevD, d, st.d, 2.6, 1.4) && Math.abs(LANES[st.lane] - p.x) < 1.25 && p.y < 1.0) {
        st.used = true;
        this.surgeT = Math.max(this.surgeT, 1.8);
        this.surgeSpeed = Math.max(this.surgeSpeed, 1.28);
        p.magnetT = Math.max(p.magnetT, 2.2);
        this.addKg(-2.0, true); this.addWill(14);
        sfx.power(); vibrate([14, 18]);
        this.burst(LANES[st.lane], 0.3, -st.d, 0xffd23f, 22, 5, 4);
        this.emit('popup', { text: 'ТУРБО-РЕЙКИ!', kind: 'power', label: '−2,0 кг · ривок' });
      }
    }
    if (stripAnyActive && !this.reduced) {
      const cPulse = 2.0 + Math.sin(this.time * 8.5) * 0.7;
      const gPulse = 2.0 + Math.sin(this.time * 8.5 + Math.PI) * 0.7;
      for (const m of this.stripCyanMats) if (m.emissive) m.emissiveIntensity = cPulse;
      for (const m of this.stripGoldMats) if (m.emissive) m.emissiveIntensity = gPulse;
    }

    // Подвійні «Ворота вибору»: смарагдовий (безпечний) vs золотий (ризик + скейт)
    if (!this.boss.active && d >= this.nextChoiceD - 90) {
      const slot = this.choiceGates.find((g) => !g.active);
      const targetD = this.nextChoiceD;
      const busy = this.obstacles.some((o) => (o.kind === 'tunnel' || o.kind === 'bridge' || o.kind === 'train') && targetD >= o.dNear - 14 && targetD <= o.dFar + 14);
      if (slot && !busy) {
        const flip = Math.floor(targetD) % 2 === 0;
        slot.active = true; slot.used = false; slot.d = targetD;
        slot.safeLane = flip ? 0 : 2; slot.riskLane = flip ? 2 : 0;
        slot.safeMesh.position.set(LANES[slot.safeLane], 0, -targetD); slot.safeMesh.visible = true;
        slot.riskMesh.position.set(LANES[slot.riskLane], 0, -targetD); slot.riskMesh.visible = true;
      }
      this.nextChoiceD += 540;
    }
    for (let i = 0; i < this.choiceGates.length; i++) {
      const cg = this.choiceGates[i];
      if (!cg.active) continue;
      if (cg.d < d - 12) { cg.active = false; cg.safeMesh.visible = false; cg.riskMesh.visible = false; continue; }
      if (!cg.used && didCrossTrigger(prevD, d, cg.d, 2.0, 1.2) && p.y < 3.6) {
        const kind = p.lane === cg.riskLane ? 'risk' : p.lane === cg.safeLane ? 'safe' : null;
        if (!kind) continue;
        cg.used = true; cg.safeMesh.visible = false; cg.riskMesh.visible = false;
        const res = resolveChoiceGate(kind, { hasBoard: p.boardT > 0 });
        this.addKg(-res.kgBonus, true);
        this.addWill(res.willBonus);
        if (res.grant === 'board') {
          p.boardT = Math.max(p.boardT, res.grantSec);
          this.kirill.setHoverboard?.(true);
        } else if (res.grant === 'magnet') {
          p.magnetT = Math.max(p.magnetT, res.grantSec);
        }
        if (res.surgeSec > 0) {
          this.surgeT = Math.max(this.surgeT, res.surgeSec);
          this.surgeSpeed = Math.max(this.surgeSpeed, res.speedMult);
        }
        sfx.power(); vibrate([16, 24]);
        this.burst(p.x, p.y + 1.4, -cg.d, kind === 'risk' ? 0xffd23f : 0x35e08b, 26, 5.2, 4.8);
        this.emit('popup', {
          text: kind === 'risk' ? 'ЗОЛОТИЙ РИЗИК!' : 'ЧИСТИЙ ШЛЯХ!',
          kind: 'power',
          label: kind === 'risk' ? `−6,0 кг · ${res.grant === 'board' ? 'скейт' : 'магніт'}` : '−3,0 кг · +20 Волі',
        });
      }
    }

    // Боси на станціях і в Експресі (перемішаний порядок біомів!)
    for (let i = 0; i < BOSS_DEFS.length; i++) {
      const def = BOSS_DEFS[i];
      if (!this.boss.active && !this.bossesTriggered.has(def.id) && d >= def.at && p.boostT <= 0 && p.jetpackT <= 0) {
        this.bossesTriggered.add(def.id);
        this.boss.start(def.id, 0);
        break;
      }
    }
    if (this.express && !this.boss.active && d >= this.nextExpressBossD && p.boostT <= 0 && p.jetpackT <= 0) {
      const bId = expressBossForLap(this.seed, this.expressLap);
      this.nextExpressBossD = d + expressDifficulty(this.expressLap, d).bossInterval;
      this.boss.start(bId, Math.max(1, this.expressLap));
    }

    if (this.nearMissCd > 0) this.nearMissCd -= dt;
    this.switches(prevD, d);
    this.collide();
    this.checkNearMiss();
    this.collect(dt);
    if (this.boss.active) this.boss.update(dt);
    this.updateDynamicLights(dt);
    if (this.state !== 'run') return;

    this.addKg(-v * dt * 0.006 * (boost ? 1.6 : p.jetpackT > 0 ? 1.35 : 1) * (this.hasSynergy('agility') && this.combo >= 8 ? 1.2 : 1) * (this.roofKingOn && p.y >= ROOF - 0.8 ? 1.5 : 1), false);

    // Обрив мосту + трамплін із слоу-мо (на середній колії кожного мосту)
    let gapVisible = false;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.kind !== 'bridge' || !o.gap) continue;
      const gp = o.gap;
      if (d >= gp.d - 85 && d <= gp.d + 25) {
        gapVisible = true;
        this.bridgeGapRig.visible = true;
        this.bridgeGapRig.position.set(LANES[gp.lane], 0, -gp.d);
        if (!gp.rampUsed && p.jetpackT <= 0 && p.boostT <= 0 && didCrossTrigger(prevD, d, gp.d - 7.5, 2.8, 1.2) && Math.abs(p.x - LANES[gp.lane]) < 1.35 && p.y < 1.6) {
          gp.rampUsed = true;
          p.y = Math.max(p.y, ground + 0.18);
          p.vy = 18.2; p.ground = false; p.airJumps = 0; p.slideT = 0; p.airSlide = false; p.coyote = 0; p.jumpBuf = 0; p.cut = false; p.takeoff = p.y;
          this.kirill.play('Jump', { fade: 0.06, timeScale: 1.43 / 0.8 });
          this.slowMoT = 0.35; this.slowMoScale = 0.52;
          sfx.jump(); sfx.whoosh(); vibrate([18, 28]);
          this.burst(LANES[gp.lane], 0.8, -(gp.d - 7.5), 0xffd23f, 22, 4.8, 5.2);
        }
        if (!gp.resolved && didCrossTrigger(prevD, d, gp.d, 2.2, 1.6) && Math.abs(p.x - LANES[gp.lane]) < 1.25) {
          gp.resolved = true;
          const res = resolveBridgeGap({ y: p.y, ironT: p.ironT, jetpackT: p.jetpackT, boostT: p.boostT, boardT: p.boardT, shieldT: p.shieldT });
          if (res.outcome === 'cleared') {
            this.stats.bridgeGaps++;
            this.addKg(-res.kgBonus, true); this.addWill(res.willBonus);
            sfx.power(); vibrate([20, 26]);
            this.burst(p.x, p.y + 0.8, -d, 0xffd23f, 26, 5.2, 5.0);
            this.emit('popup', { text: 'ПОЛІТ НАД ПРІРВОЮ!', kind: 'power', label: '−4,0 кг · +20 Волі' });
          } else if (res.outcome === 'iron_clear') {
            this.addKg(-res.kgBonus, true);
            this.emit('popup', { text: 'ЗАЛІЗНИЙ СТРИБОК!', kind: 'power' });
          } else if (res.outcome === 'board_save') {
            this.shatterBoard(null); p.vy = 14; p.ground = false;
          } else if (res.outcome === 'shield_save') {
            this.saveByShield(null); p.vy = 14; p.ground = false;
          } else if (res.outcome === 'crash') {
            this.crash(o); return;
          }
        }
      }
    }
    if (!gapVisible && this.bridgeGapRig.visible && !this._debugGapHold) this.bridgeGapRig.visible = false;
    if (this.bridgeGapRig.visible) {
      if (this.chasmWaterTex) {
        this.chasmWaterTex.offset.y = (this.time * 0.22) % 1;
      }
      if (this.chasmBeaconMats.length) {
        const pulse = this.reduced ? 2.6 : 1.6 + Math.abs(Math.sin(this.time * 5.2)) * 2.6;
        for (let i = 0; i < this.chasmBeaconMats.length; i++) this.chasmBeaconMats[i].emissiveIntensity = pulse;
      }
    }

    // Штормова блискавка + «Перевантаження броні» в Залізному режимі
    if (!this.boss.active && !this.lightning && d >= this.nextLightningD && (this.currentBiome?.id === 'iron_storm' || this.expressLap >= 2 || d >= 1450)) {
      const inTun = this.obstacles.some((o) => o.kind === 'tunnel' && d >= o.dNear - 15 && d <= o.dFar + 40);
      if (!inTun) {
        const strikeLane = p.lane;
        const strikeD = d + Math.max(22, v * 1.05);
        this.lightning = { lane: strikeLane, d: strikeD, struck: false, flashT: 0 };
      }
      this.nextLightningD += this.currentBiome?.id === 'iron_storm' ? 190 : 340;
    }
    if (this.lightning) {
      const L = this.lightning;
      this.lightningRig.visible = true;
      this.lightningRig.position.set(LANES[L.lane], 0, -L.d);
      if (!L.struck) {
        this.lightningBolt.visible = false;
        const pulse = Math.sin(this.time * 22);
        this.lightningRing.scale.setScalar(1.05 + pulse * 0.16);
        this.lightningRing.material.opacity = 0.78 + Math.abs(pulse) * 0.22;
        this.lightningRingInner.scale.setScalar(0.95 - pulse * 0.14);
        this.lightningRingInner.material.opacity = 0.72 + Math.abs(pulse) * 0.26;
        this.lightningDisc.scale.setScalar(1.05 + (pulse + 1) * 0.16);
        this.lightningDisc.material.opacity = 0.56 + Math.abs(pulse) * 0.28;
        this.lightningImpactGlow.material.opacity = 0;
        if (!this._debugLightHold && d >= L.d - 1.5) {
          L.struck = true; L.flashT = 0.32;
          this.rebuildLightningBolt();
          this.lightningBolt.visible = true;
          this._lightningFlashT = 0.32;
          this.lightningRing.scale.setScalar(1.42);
          this.lightningRing.material.opacity = 1;
          this.lightningDisc.scale.setScalar(1.65);
          this.lightningDisc.material.opacity = 0.96;
          this.lightningImpactGlow.material.opacity = 0.95;
          this.lightningSkyGlow.material.opacity = 0.78;
          this._boltCoreMat.opacity = 1;
          this._boltHaloMat.opacity = 0.72;
          sfx.thunder();
          this.actionLight.color.set('#9EF8FF');
          this.actionLight.position.set(LANES[L.lane], 4.5, -L.d);
          this.actionLight.intensity = 9.0;
          const res = resolveLightningStrike({
            playerLane: p.lane, strikeLane: L.lane,
            ironT: p.ironT, jetpackT: p.jetpackT, boostT: p.boostT, boardT: p.boardT, shieldT: p.shieldT,
          });
          if (res.outcome === 'overload') {
            this.stats.thorOverloads++;
            p.ironT += res.ironExtend;
            this.addKg(-res.kgBonus, true);
            this.shockwave(); this.shake = 0.45; vibrate([30, 40, 50]);
            this.burst(p.x, p.y + 1.4, -d, 0x9ef8ff, 30, 6.0, 5.5);
            this.emit('popup', { text: 'ПЕРЕВАНТАЖЕННЯ БРОНІ!', kind: 'power', label: '−5,0 кг · +2 с' });
          } else if (res.outcome === 'dodge') {
            this.addKg(-res.kgBonus, true); this.addWill(res.willBonus);
            this.emit('popup', { text: 'УВОРОТ ВІД БЛИСКАВКИ!', kind: 'power', label: '−1,5 кг · +10 Волі' });
          } else if (res.outcome === 'board_save') {
            this.shatterBoard(null);
          } else if (res.outcome === 'shield_save') {
            this.saveByShield(null);
          } else if (res.outcome === 'zap') {
            this.stumble(null);
            this.emit('popup', { text: 'УДАР БЛИСКАВКИ!', kind: 'bad' });
          }
        }
      } else {
        if (!this._debugLightHold) {
          L.flashT -= dt;
          this._lightningFlashT = Math.max(0, this._lightningFlashT - dt);
          const k = MathUtils.clamp(L.flashT / 0.32, 0, 1);
          const flicker = 0.75 + Math.sin(this.time * 90) * 0.25;
          this._boltCoreMat.opacity = k * flicker;
          this._boltHaloMat.opacity = 0.72 * k;
          this.lightningImpactGlow.material.opacity = 0.95 * k * k;
          this.lightningSkyGlow.material.opacity = 0.78 * k;
          this.lightningDisc.material.opacity = 0.9 * k;
          this.lightningRing.material.opacity = k;
          this.lightningRing.scale.setScalar(1.4 + (1 - k) * 0.8);
          if (L.flashT <= 0) {
            this.lightning = null;
            this.lightningRig.visible = false;
            this.lightningBolt.visible = false;
            this.lightningImpactGlow.material.opacity = 0;
            this.lightningSkyGlow.material.opacity = 0;
          }
        }
      }
    }

    // Неоновий портал зміни біому Експресу
    if (this.portalState) {
      const ps = this.portalState;
      if (!ps.crossed && d >= ps.d) {
        ps.crossed = true;
        sfx.portal(); vibrate([20, 30]);
        this.triggerRing(p.x, p.y + 0.5, -d, ps.colorHex);
        this.burst(p.x, p.y + 1.6, -d, ps.colorHex, 28, 5.6, 5.2);
      }
      if (d > ps.d + 10 && !this._debugPortalHold) {
        this.portalState = null;
        this.biomePortal.visible = false;
      }
    }

    // Паркур-комбо «Король дахів»: 3+ вагони підряд по дахах
    if (p.ground && p.y >= ROOF - 0.5) {
      let curTrain = null;
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.kind === 'train' && o.runnable && o.lane === p.lane && d >= o.dNear - 0.8 && d <= o.dFar + 0.8) { curTrain = o; break; }
      }
      if (curTrain && curTrain !== this.roofCarId) {
        this.roofCarId = curTrain;
        this.roofStreak++;
        const rk = evalRoofKing(this.roofStreak);
        if (rk.active && !this.roofKingOn) {
          this.roofKingOn = true;
          this.stats.roofKing++;
          sfx.comboUp(3);
          this.emit('popup', { text: 'КОРОЛЬ ДАХІВ!', kind: 'power', label: '×1,5 скидання на дахах' });
        }
      }
      if (this.roofKingOn && !this.reduced) {
        this.burst(p.x, p.y + 0.15, -d + 0.3, 0xffd23f, 2, 1.4, 1.4);
      }
    } else if (p.ground && p.y < 0.25 && p.jetpackT <= 0 && p.boostT <= 0) {
      this.roofStreak = 0;
      this.roofCarId = null;
      this.roofKingOn = false;
    }
    // тренер: відстає, поки біжиш чисто; наздоганяє, коли Кирило гальмує
    this.coachGap = Math.min(28, this.coachGap + dt * (boost ? 5.5 : 0.72) - (vNom - Math.min(v, vNom)) * dt);
    this.ev.coach.gap = this.coachGap; this.emit('coach', this.ev.coach);
    if (this.coachGap < 7) {
      this.say('coach');
      if ((this.shoutT -= dt) <= 0) { this.shoutT = 3.2; sfx.whistle(); this.emit('shout', { text: r3(SHOUTS) }); }
    }
    if (this.coachGap <= 1.2) { this.caught(); return; }

    const next = STATIONS[this.stationNext];
    if (next) {
      if (this.world.stationIdx !== this.stationNext && d > next.at - 230) this.world.station(this.stationNext, this.park);
      if (d >= next.at) {
        if (!this.world.biomeLock) this.world.goTo(this.stationNext);
        sfx.chime();
        if (this.stats.stumbles === 0 && this.stats.bumps === 0) this.stats.cleanTo = this.stationNext;
        this.emit('station', { idx: this.stationNext, name: next.name });
        this.emit('say', { id: 'station', name: next.name });
        this.stationNext++;
      }
    }
    this.ev.progress.d = d; this.emit('progress', this.ev.progress);
    this.clackD += v * dt; if (this.clackD > 25) { this.clackD = 0; sfx.clack(); }
    sfx.rumble(Math.min(1, v / 26));

    if (d >= FINISH_AT && !this.express) {
      this.express = true;
      sfx.finish(); vibrate([30, 60, 30, 60, 90]);
      this.burst(p.x, p.y + 1.4, -d - 2, 0xffd23f, 28, 5.2, 5.5);
      this.coachGap = Math.min(28, this.coachGap + 10);
      this.emit('event', { id: 'green', title: 'НОВЕ ЖИТТЯ!', text: 'Фініш пройдено! Експрес-режим на рекорд' });
      this.emit('station', { idx: STATIONS.length - 1, name: 'ЕКСПРЕС' });
      this.emit('arrive', this.result);
      this.appendExpressChunk();
    }
    if (this.express && d > this.expressEnd - 350) this.appendExpressChunk();

    this.spawn();
    this.recycle();
    this.placeHeroes(dt);
  }

  /** Стрілка: колесо (на землі) веде в іншу колію. Перестрибнув — лишився. */
  switches(prevD, d) {
    const p = this.p;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.kind !== 'switch' || o.crossed || prevD > o.dNear || d < o.dNear) continue;
      o.crossed = true;
      if (o.lane !== p.lane || Math.abs(p.x - LANES[o.lane]) > 0.9 || p.boostT > 0) continue;
      const ps = resolvePowerSwitch({
        jumping: !p.ground && p.y > 0.25,
        swipeAge: this.time - this.lastSwipeAt,
        boosted: p.boostT > 0,
      });
      if (ps.outcome === 'perfect') {
        this.addKg(-ps.kgBonus, true);
        this.addWill(ps.willBonus);
        this.surgeT = Math.max(this.surgeT, ps.surgeSec);
        this.surgeSpeed = Math.max(this.surgeSpeed, 1.24);
        sfx.power(); vibrate([12, 16]);
        this.burst(p.x, p.y + 0.5, -o.dNear, 0x00f5d4, 18, 4, 4);
        this.emit('popup', { text: 'ІДЕАЛЬНА СТРІЛКА!', kind: 'power', label: '−2,0 кг · +15 Волі' });
        continue;
      }
      if (this.blocked(o.to)) { this.bump(o.to > o.lane ? 1 : -1); continue; }
      p.laneFrom = p.lane; p.lane = o.to; p.vx += (o.to > o.lane ? 1 : -1) * 4;
      this.stats.switches++;
      sfx.clank(); vibrate(14);
      this.emit('popup', { text: 'Стрілка!', kind: 'power' });
    }
  }

  addCombo(step) {
    this.combo += step;
    if (this.combo > this.stats.maxCombo) this.stats.maxCombo = this.combo;
    const table = this.hasSynergy('greed') ? COMBO_GREED : COMBO;
    let m = 1; for (const [n, k] of table) if (this.combo >= n) m = k;
    if (m !== this.mult) { this.mult = m; this.emit('combo', { n: this.combo, mult: m, up: true }); sfx.comboUp(m); if (m >= 2) this.say('combo'); }
    else if (this.combo >= 8) this.emit('combo', { n: this.combo, mult: m });
  }

  checkNearMiss() {
    const p = this.p, d = this.d;
    if (p.boostT > 0 || p.jetpackT > 0 || this.nearMissCd > 0 || this.state !== 'run') return;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (!o.solid || o.hit || o.flee || o.nearMissed || o.kind === 'ramp' || o.kind === 'beam') continue;
      const laneDodge = d >= o.dNear - 0.5 && d <= o.dNear + 4.0 && o.lane === p.laneFrom && p.lane !== o.lane && Math.abs(p.x - LANES[o.lane]) < 2.25;
      const top = this.topAt(o, d);
      const jumpSkim = o.kind !== 'train' && d >= o.dNear - 0.2 && d <= o.dFar + 0.6 && Math.abs(p.x - LANES[o.lane]) < 1.0 && !p.ground && p.y >= top - 0.45 && p.y <= top + 0.65;
      if (!laneDodge && !jumpSkim) continue;
      o.nearMissed = true;
      this.nearMissCd = 0.7;
      this.stats.nearMisses++;
      const dfLv = this.perkLv('dodgeFlow');
      this.addCombo(dfLv >= 2 ? 3 : 2);
      const rkLv = this.perkLv('riskX2');
      const riskK = rkLv >= 3 ? 2.5 : rkLv >= 2 ? 2.0 : rkLv >= 1 ? 1.5 : 1;
      const dfK = dfLv >= 3 ? 2.2 : dfLv >= 2 ? 1.8 : dfLv >= 1 ? 1.4 : 1;
      const delta = -0.5 * riskK * dfK;
      this.addKg(delta, true);
      this.addWill(dfLv >= 3 ? 16 : 12);
      this.burst(p.x, p.y + 1.0, -d, 0xffd23f, 16, 4.0, 4.6);
      sfx.whoosh(); vibrate(18);
      this.emit('popup', { text: fmtDelta(delta), kind: 'power', label: 'Ледь не зачепив!' });
      return;
    }
  }

  appendExpressChunk() {
    this.expressLap++;
    this.expressHeartsGiven = 0;
    const cap = expressHeartCap(this.expressLap);
    if (this.p.hearts > cap) { this.p.hearts = cap; this.emit('heart', { n: this.p.hearts }); }
    const biome = getExpressBiome(this.expressLap);
    this.currentBiome = biome;
    if (biome) {
      this.world.setBiome(biome);
      this.showBiomePortal(biome, this.d + 42);
      this.emit('biome', biome);
    }
    const ed = expressDifficulty(this.expressLap, this.d);
    const spdPct = Math.round((ed.speedDiffK - 1) * 100);
    const m = (ed.kgMult * (biome?.kgBonus || 1)).toFixed(2).replace('.', ',');
    this.emit('event', {
      id: 'green',
      title: `КОЛО ${this.expressLap} · ${biome ? biome.short.toUpperCase() : 'ЕКСПРЕС'}`,
      text: `${biome ? `${biome.mutator} · ` : ''}Швидкість +${spdPct}% · кг ×${m}`,
    });
    const next = buildTrack(this.seed + this.expressLap * 997, { lens: this.lens, rakes: this.rakes });
    const cutStart = 1600, cutEnd = FINISH_AT - 100, shift = this.expressEnd - cutStart;
    const obs = [];
    for (const o of next.obstacles) {
      if (o.d < cutStart || o.d >= cutEnd) continue;
      const c = { ...o, d: o.d + shift };
      c.appear = c.s ? c.d - (AHEAD - 10) / (1 - c.s) : c.d - AHEAD;
      obs.push(c);
    }
    obs.sort((a, b) => a.appear - b.appear);
    this.spawnOrder.push(...obs);
    for (const it of next.items) {
      if (it.d >= cutStart && it.d < cutEnd) this.track.items.push({ ...it, d: it.d + shift });
    }
    for (const ev of next.events) {
      if (ev.d >= cutStart && ev.d < cutEnd && ev.id !== 'dnipro') this.track.events.push({ ...ev, d: ev.d + shift });
    }
    this.expressEnd += (cutEnd - cutStart);
  }

  collide() {
    const p = this.p, d = this.d;
    if (p.boostT > 0 || p.jetpackT > 0) return;
    // на даху в тунель: тепер можна ПРИГНУТИСЯ (↓)!
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.kind !== 'tunnel') continue;
      if (p.y > ROOF - 0.4 && d > o.dNear - 32 && d < o.dNear - 6 && p.slideT <= 0 && !o.hinted) {
        o.hinted = true;
        this.emit('popup', { text: '↓ ПРИГНИСЬ · ТУНЕЛЬ!', kind: 'bad', label: 'свайп вниз' });
      }
      if (d > o.dNear - 0.3 && d < o.dFar) {
        const res = resolveTunnelRoofCollision({
          y: p.y, slideT: p.slideT, shieldT: p.shieldT, boostT: p.boostT, jetpackT: p.jetpackT, boardT: p.boardT,
        });
        if (res === 'duck') {
          p.slideT = Math.max(p.slideT, 0.32);
          if (!o.ducked) {
            o.ducked = true;
            this.stats.slides++;
            this.addKg(-1.5, true);
            this.addWill(10);
            sfx.whoosh();
            this.burst(p.x, p.y + 0.6, -d, 0x00f5d4, 16, 3.6, 3.0);
            this.emit('popup', { text: '−1,5 кг', kind: 'power', label: 'ПРОСКОВЗНУВ У ТУНЕЛЬ!' });
          }
          continue;
        }
        if (res === 'board_save') { this.shatterBoard(o); p.y = 0; p.ground = false; return; }
        if (res === 'shield_save') { this.saveByShield(o); p.y = 0; p.ground = false; return; }
        if (res === 'crash') { this.crash(o); return; }
      }
    }
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.hit || o.flee || !o.solid || o.kind === 'ramp') continue;
      if (d + 0.35 < o.dNear || d - 0.35 > o.dFar) continue;
      const dx = Math.abs(p.x - LANES[o.lane]);
      if (dx > 1.25) continue;
      const top = this.topAt(o, d);
      if (o.kind === 'beam') { if (p.slideT > 0) { if (!o.counted) { o.counted = true; this.stats.slides++; } continue; } }
      else if (o.kind === 'train') {
        if (p.y >= top - 0.75) {
          if (p.y < top) { p.y = top; p.vy = Math.max(0, p.vy); p.ground = true; p.airJumps = 0; }
          continue;
        }
      }
      else if (p.y >= top - 0.45) { if (!o.counted && !p.ground) { o.counted = true; this.stats.hops++; } continue; }
      if (this.surgeT > 0 && this.surgeSpeed >= 1.25 && o.kind !== 'train' && o.kind !== 'buffer') {
        o.hit = true;
        sfx.clank();
        this.burst(p.x, p.y + 0.6, -d, 0xffd23f, 14, 3.6, 3.6);
        continue;
      }
      if (p.boardT > 0 && o.kind !== 'train' && o.kind !== 'buffer') {
        o.hit = true;
        this.addKg(-0.5, true);
        sfx.clank();
        this.burst(p.x, p.y + 0.5, -d, 0x00f5d4, 12, 3.0, 3.2);
        this.emit('popup', { text: '−0,5 кг', kind: 'power', label: 'ГРАЙНД!' });
        continue;
      }
      if (p.ironT > 0) {
        if (o.kind === 'train') o.flee = true;
        o.hit = true;
        this.hitStop = 0.04; this.shake = 0.28;
        sfx.bossHit(); vibrate(22);
        this.burst(p.x, p.y + 1.2, -d, 0x00f5d4, 20, 4.8, 5.0);
        this.addKg(this.perkLv('ironCore') >= 3 ? -2.5 : -1.0, true);
        this.emit('popup', { text: this.perkLv('ironCore') >= 3 ? '−2,5 кг' : '−1,0 кг', kind: 'power', label: 'ЗАЛІЗНИЙ УДАР!' });
        continue;
      }
      // боком: Кирило ще між коліями — відкидає назад, не смерть
      if (o.lane !== p.lane || dx > 0.75) {
        if (p.invulnT > 0) continue;
        const dir = Math.sign(LANES[o.lane] - p.x) || 1;
        if (o.lane === p.lane) { p.lane = p.laneFrom; }
        this.bump(dir);
        continue;
      }
      if (o.kind === 'train' || o.kind === 'buffer') { this.hit(o); if (this.state !== 'run') return; }
      else this.stumble(o);
    }
  }

  hit(o) {
    const p = this.p;
    if (p.invulnT > 0) { o.hit = true; return; }
    if (p.boardT > 0) { this.shatterBoard(o); return; }
    if (p.shieldT > 0) { this.saveByShield(o); return; }
    o.hit = true;
    this.crash(o);
  }

  shatterBoard(o) {
    const p = this.p;
    p.boardT = 0; p.invulnT = 1.2;
    this.boardSparkT = 0;
    this.kirill.setHoverboard?.(false);
    if (p.ground && p.slideT <= 0 && p.boostT <= 0) this.kirill.play(this.speed > 17.5 ? 'Sprint' : 'Run', { fade: 0.12 });
    if (o) o.hit = true;
    this.clearAhead(36, false);
    this.shake = 0.42; sfx.shockwave(); vibrate([25, 35, 45]);
    this.burst(p.x, p.y + 0.6, -this.d, 0x00f5d4, 28, 5.4, 5.0);
    this.triggerRing(p.x, p.y + 0.12, -this.d, 0x00f5d4);
    if (this.perkLv('hoverMaster') >= 3) this.addKg(-4.0, true);
    this.emit('power', { kind: 'board', left: 0 });
    this.emit('popup', { text: 'СКЕЙТ ВРЯТУВАВ!', kind: 'power', label: this.perkLv('hoverMaster') >= 3 ? '−4,0 кг вибух' : 'удар поглинуто' });
  }

  spawnSkyRibbon() {
    const count = this.perkLv('bountyHunter') >= 3 ? 22 : 18;
    for (let i = 0; i < count; i++) {
      const dd = this.d + 16 + i * 5.2;
      const lane = i < 6 ? 1 : i < 12 ? (i % 2 === 0 ? 0 : 1) : (i % 2 === 0 ? 2 : 1);
      const kind = i % 4 === 0 ? 'dumbbell' : 'broccoli';
      this.pickup({ kind, lane, d: dd, y: JETPACK_Y + 0.7 });
    }
  }

  collect(dt) {
    const p = this.p, d = this.d;
    const magLv = this.perkLv('broccoliMagnet');
    const boost = p.boostT > 0, magnet = p.magnetT > 0 || magLv > 0;
    const magRange = magLv >= 2 ? 19 : magLv >= 1 ? 14 : 16;
    for (let i = 0; i < this.pickups.length; i++) {
      const it = this.pickups[i];
      if (it.taken) continue;
      const dz = it.d - d;
      if (it.fly > 0) { // магніт тягне до Кирила
        it.fly = Math.min(1, it.fly + dt * 4);
        if (it.fly >= 1) { it.taken = true; this.take(it); }
        continue;
      }
      if (magnet && it.good && dz < magRange && dz > -1 && (magLv >= 2 || p.jetpackT > 0 || Math.abs(it.y - p.y) < 3.6)) {
        it.fly = 0.01; it.fx = LANES[it.lane]; it.fy = it.y; it.fz = -it.d; continue;
      }
      if (dz > 1.2 || dz < -1.0) continue;
      if ((boost || p.jetpackT > 0) && !it.good && !it.power) {
        it.taken = true;
        this.freePickup(it);
        this.burst(LANES[it.lane], it.y + 0.5, -it.d, 0xffd23f, 8, 2.8, 3.0);
        continue;
      }
      const dx = Math.abs(LANES[it.lane] - p.x);
      const top = p.y + (p.slideT > 0 ? 0.9 : 1.8);
      if (!boost && p.jetpackT <= 0 && (dx > 1.3 || it.y + 0.4 < p.y - 0.2 || it.y > top + 0.35)) continue;
      if (p.jetpackT > 0 && (dx > 1.85 || Math.abs(it.y - p.y) > 2.6)) continue;
      it.taken = true; this.take(it);
    }
  }

  take(it) {
    const def = ITEMS[it.kind], p = this.p;
    this.freePickup(it);
    const px = p.x, py = p.y + 1.0, pz = -this.d;
    if (def.power) {
      this.burst(px, py, pz, 0xffd23f, 22, 4.4, 5.2);
      this.stats.powers++;
      if (def.power === 'shield') { p.shieldT = SHIELD_T; sfx.power(); vibrate([15, 30, 15]); this.emit('popup', { text: 'Кросівки!', kind: 'power', label: 'один удар не рахується' }); }
      else if (def.power === 'boost') this.startBoost();
      else if (def.power === 'whistle') this.whistle();
      else if (def.power === 'magnet') { p.magnetT = MAGNET_T; this.stats.magnets++; sfx.power(); vibrate([15, 30, 15]); this.emit('popup', { text: 'Магніт!', kind: 'power', label: 'корисне летить саме' }); }
      else if (def.power === 'heart') {
        const cap = expressHeartCap(this.expressLap);
        if (this.expressLap >= 2 && this.expressHeartsGiven >= 1) {
          this.addKg(-3.0, true);
          this.emit('popup', { text: '−3,0 кг', kind: 'power', label: 'ліміт сердець кола' });
        } else {
          this.expressHeartsGiven++;
          p.hearts = capHearts(Math.min(cap, p.hearts + 1));
          sfx.power(); vibrate([15, 30, 15]);
          this.emit('popup', { text: 'Друге дихання', kind: 'power', label: 'тренер спіймає — вирвешся' });
          this.emit('heart', { n: p.hearts });
        }
      }
      else if (def.power === 'jetpack') {
        p.jetpackT = JETPACK_T; p.slideT = 0; p.ground = false; p.invulnT = Math.max(p.invulnT, 0.8);
        this.kirill.setJetpack?.(true);
        this.spawnSkyRibbon();
        sfx.ironMode(); vibrate([20, 30, 40]);
        this.triggerRing(px, p.y + 0.2, pz, 0x00f5d4);
        this.emit('popup', { text: 'ТУРБО-РАНЕЦЬ!', kind: 'power', label: 'небесна траса 5,5 с' });
      }
      else if (def.power === 'board') {
        p.boardT = BOARD_BASE_T + this.perkLv('hoverMaster') * 3;
        this.kirill.setHoverboard?.(true);
        sfx.power(); vibrate([15, 25]);
        this.triggerRing(px, p.y + 0.1, pz, 0x00f5d4);
        this.emit('popup', { text: 'РЕЙКОВИЙ СКЕЙТ!', kind: 'power', label: 'грайнд + 1 щит' });
      }
      else if (def.power === 'gift') {
        this.addKg(-5.0, true);
        this.addWill(45);
        sfx.jingle(); vibrate([15, 25, 40]);
        this.burst(px, py, pz, 0xf4f7ff, 22, 4.6, 5.4);
        this.triggerRing(px, p.y + 0.12, pz, 0xffd23f);
        this.emit('popup', { text: '−5,0 кг · ПОДАРУНОК!', kind: 'power', label: '❄ +45% Залізної волі' });
      }
      return;
    }
    this.stats[it.kind]++;
    if (def.good) {
      this.burst(px, py, pz, 0x35e08b, 14, 3.4, 4.2);
      this.stats.good++;
      this.addCombo(1);
      const kg = def.kg * this.mult * (this.perkLv('broccoliMagnet') >= 3 ? 1.35 : 1);
      this.addKg(kg, true);
      this.addWill(4 * this.mult);
      this.coachGap = Math.min(28, this.coachGap + 0.35);
      sfx.good(this.mult); vibrate(10);
      this.emit('popup', { text: fmtDelta(kg), kg, kind: 'good', label: def.label });
    } else {
      const mode = resolveJunkCollision(p);
      if (mode === 'smash_iron') {
        this.burst(px, py, pz, 0xffd23f, 18, 4.0, 4.6);
        this.addKg(-1.5, true);
        sfx.good(1.5); vibrate(14);
        this.emit('popup', { text: '−1,5 кг', kind: 'power', label: `РОЗТРОЩИВ ${def.label.toUpperCase()}!` });
      } else if (mode === 'sweep_boost') {
        this.burst(px, py, pz, 0xffd23f, 12, 3.4, 3.8);
        return;
      } else {
        this.burst(px, py, pz, 0xff5544, 14, 3.4, 3.6);
        this.stats.bad++; this.stats.junk++; if (it.kind === 'burger') this.stats.burgers++;
        this.breakCombo();
        const rkLv = this.perkLv('riskX2');
        const penK = rkLv >= 3 ? 1.6 : rkLv >= 2 ? 1.45 : rkLv >= 1 ? 1.3 : 1;
        const pen = def.kg * penK;
        this.addKg(pen, true);
        this.coachGap -= def.coach * this.coachPenFactor();
        sfx.bad(); vibrate(35);
        this.say('junk');
        this.emit('popup', { text: fmtDelta(pen), kg: pen, kind: 'bad', label: def.label });
        if (this.coachGap <= 1.2) this.caught();
      }
    }
  }

  emitWeight(delta) {
    this.ev.weight.kg = this.kg;
    this.ev.weight.lost = this.lostKg;
    this.ev.weight.delta = delta;
    this.emit('weight', this.ev.weight);
  }
  addKg(delta, visible) {
    const before = this.kg;
    const beforeLost = this.lostKg;
    const mult = delta < 0
      ? (this.expressLap > 0 ? expressDifficulty(this.expressLap, this.d).kgMult * (this.currentBiome?.kgBonus || 1) : 1) * (this.dailyBonusMult || 1) * (this.overdriveMult || 1)
      : 1;
    const applied = delta * mult;
    this.lostKg = MathUtils.clamp(this.lostKg - applied, -60, MAX_RUN_KG);
    this.kg = MathUtils.clamp(START_KG - this.lostKg, MIN_KG, 250);
    if (visible || Math.floor(before * 10) !== Math.floor(this.kg * 10) || Math.floor(beforeLost * 10) !== Math.floor(this.lostKg * 10)) {
      this.emitWeight(visible ? applied : 0);
    }
  }

  emitWill(force = false) {
    const p = this.p, active = p.ironT > 0;
    const tune = ironWillTuning(this.expressLap, this.perkLv('ironCore'));
    const pct = Math.round(this.will);
    const left = active ? p.ironT / tune.duration : 0;
    if (!force && !active && pct === this.willSent) return;
    this.willSent = pct;
    this.ev.will.pct = pct;
    this.ev.will.ready = pct >= 100 && !active && this.ironLockoutT <= 0;
    this.ev.will.active = active;
    this.ev.will.left = left;
    this.ev.will.lockout = Math.ceil(this.ironLockoutT || 0);
    this.emit('will', this.ev.will);
  }

  addWill(amt) {
    if (this.p.ironT > 0 || this.ironLockoutT > 0 || amt <= 0) return;
    const tune = ironWillTuning(this.expressLap, this.perkLv('ironCore'));
    this.will = Math.min(100, this.will + amt * tune.chargeScale);
    this.emitWill();
  }

  activateIronWill() {
    const p = this.p;
    if (this.will < 100 || p.ironT > 0 || this.ironLockoutT > 0 || this.state !== 'run') return false;
    const tune = ironWillTuning(this.expressLap, this.perkLv('ironCore'));
    this.will = 0;
    p.ironT = tune.duration;
    p.invulnT = Math.max(p.invulnT, 0.5);
    this.stats.ironModes++;
    this.kirill.setIronGlow(true);
    if (this.perkLv('ironCore') >= 2) this.shockwave();
    sfx.ironMode(); vibrate([25, 30, 50]);
    this.burst(p.x, p.y + 1.0, -this.d, 0x00f5d4, 28, 5.2, 5.4);
    this.triggerRing(p.x, p.y + 0.12, -this.d, 0x00f5d4);
    GRADE.ab.value = Math.max(GRADE.ab.value, 0.72);
    this.emitWill(true);
    this.emit('iron', { on: true });
    this.emit('popup', { text: 'ЗАЛІЗНА ВОЛЯ!', kind: 'power', label: 'броня активована' });
    return true;
  }

  shockwave() {
    const p = this.p, d = this.d;
    let cleared = 0;
    for (let i = 0; i < this.pickups.length; i++) {
      const it = this.pickups[i];
      if (it.taken || it.good || it.power) continue;
      if (it.d >= d - 2.0 && it.d <= d + 7.5) {
        it.taken = true;
        this.freePickup(it);
        cleared++;
        this.burst(LANES[it.lane], it.y + 0.5, -it.d, 0xffd23f, 10, 3.0, 3.2);
      }
    }
    const parried = this.boss.active ? this.boss.tryParry() : false;
    if (cleared > 0 || parried) {
      this.stats.shockwaves++;
      if (cleared > 0) {
        const kg = (this.perkLv('doubleJump') >= 3 ? -3.0 : -0.5) * cleared;
        this.addKg(kg, true);
        this.addWill(cleared * 6);
        sfx.shockwave(); vibrate(18);
        this.burst(p.x, p.y + 0.25, -d, 0x00f5d4, 24, 5.4, 3.8);
        this.triggerRing(p.x, p.y + 0.12, -d, 0x00f5d4);
        if (!parried) this.emit('popup', { text: fmtDelta(kg), kind: 'power', label: 'УДАРНА ХВИЛЯ!' });
      }
    }
  }

  openPerkChoice(bossId) {
    this.perkOptions = pickPerkPair(this.seed, bossId + this.expressLap * 3, this.perks);
    this.perkPause = true;
    sfx.rumble(0);
    this.emit('perkChoice', { options: this.perkOptions, bossId });
  }

  choosePerk(idx) {
    if (!this.perkPause || !this.perkOptions) return;
    const opt = this.perkOptions[idx];
    if (!opt) return;
    this.perkPause = false;
    this.perkOptions = null;
    if (opt.id === 'overdriveContract') {
      this.overdriveMult = +(this.overdriveMult * 1.25).toFixed(3);
      this.overdriveSpeed = Math.min(1.24, +(this.overdriveSpeed * 1.06).toFixed(3));
      this.stats.perks.push('overdriveContract');
    } else if (opt.id === 'tacticalClear') {
      this.coachGap = 28;
      this.addKg(-12.0, true);
      this.clearAhead(45, false);
      this.stats.perks.push('tacticalClear');
    } else {
      const nextLv = Math.min(opt.maxLv || 3, this.perkLv(opt.id) + 1);
      this.perks.set(opt.id, nextLv);
      this.stats.perks.push(`${opt.id}:L${nextLv}`);
      this.buildSynergies = computeBuildSynergies(this.perks);
      if (opt.id === 'heavyArmor' && nextLv === 1) {
        const cap = expressHeartCap(this.expressLap);
        this.p.hearts = capHearts(Math.min(cap, this.p.hearts + 1));
        this.emit('heart', { n: this.p.hearts });
      }
    }
    this.p.invulnT = Math.max(this.p.invulnT, 1.2);
    sfx.perkPick(); vibrate(16);
    this.burst(this.p.x, this.p.y + 1.2, -this.d, 0xffd23f, 24, 4.5, 4.8);
    this.emit('perks', [...this.perks.entries()].map(([id, lv]) => ({ id, lv })));
    this.emit('synergies', this.buildSynergies);
    this.emit('perkChoice', { options: null });
    this.emit('popup', { text: opt.title.toUpperCase(), kind: 'power', label: opt.nextLv ? `рівень ${opt.nextLv}` : 'контракт прийнято' });
  }

  spawnGiftAhead(dist = 24, lane = this.p.lane) {
    this.pickup({ kind: 'gift', lane, d: this.d + dist, y: 1.05 });
  }

  /** Розчистити колію [d, d + range]: те, що ще не на сцені, не з'явиться; що стоїть — прибрати (boost) чи прогнати (свисток). */
  clearAhead(range, flee) {
    const a = this.d, b = this.d + range;
    this.clears.push([a, b]);
    if (this.clears.length > 6) this.clears.shift();
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (!o.solid || o.dNear > b || o.dFar < a - 2) continue;
      if (flee && o.kind === 'train') { o.flee = true; continue; }
      this.freeObstacle(o); this.obstacles.splice(i, 1);
    }
  }

  startBoost() {
    const p = this.p;
    p.boostT = BOOST_T; p.slideT = 0; this.stats.tarpans++;
    p.vy = 9; p.ground = false;
    this.clearAhead(speedAt(this.d) * BOOST_K * BOOST_T + 30, false);
    let sponsor = null;
    if (this.tarpanSponsors?.length && this.tarpanPlate) {
      sponsor = this.tarpanSponsors[this.tarpanSponsorIdx++ % this.tarpanSponsors.length];
      paintTarpanPlate(this.tarpanPlate, sponsor);
      this.tarpanPlate.visible = true;
    } else if (this.tarpanPlate) {
      this.tarpanPlate.visible = false;
    }
    this.boostTrain.visible = true; this.boostIn = 0;
    this.kirill.play('Celebrate', { fade: 0.2 });
    sfx.horn(); vibrate([20, 40, 60]);
    this.say('boost');
    this.emit('boost', { on: true });
    this.emit('popup', { text: sponsor ? `👑 «Тарпан» від ${sponsor}!` : '«Тарпан»!', kind: 'power' });
  }

  endBoost() {
    const p = this.p;
    p.boostT = 0; p.vy = 7; p.ground = false; p.invulnT = 0.8; p.takeoff = p.y; p.cut = false;
    this.kirill.play('Jump', { fade: 0.1, timeScale: 1.6 });
    this.boostOut = 0;
    this.emit('boost', { on: false });
    this.ev.power.kind = 'boost'; this.ev.power.left = 0; this.emit('power', this.ev.power);
  }

  whistle() {
    this.stats.whistles++;
    this.clearAhead(90, true);
    sfx.horn(); sfx.whistle(); vibrate([20, 30, 20]);
    this.emit('popup', { text: 'Колія вільна!', kind: 'power', label: 'свисток машиніста' });
  }

  recycle() {
    const d = this.d;
    let n = 0;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const gone = o.dFar < d - 25 || (o.flee && o.dNear > d + AHEAD + 20);
      if (gone) this.freeObstacle(o); else this.obstacles[n++] = o;
    }
    this.obstacles.length = n;
    n = 0;
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.taken) continue;
      if (p.d < d - 6) { this.freePickup(p); continue; }
      this.pickups[n++] = p;
    }
    this.pickups.length = n;
  }

  animatePickups(dt) {
    let n = 0;
    const tm = performance.now() / 1000, kz = -this.d, kx = this.p.x, ky = this.p.y + 1;
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.taken) continue;
      p.spin += dt * 2.4;
      const bob = Math.sin(tm * 3 + p.d) * 0.12;
      let x = LANES[p.lane], y = p.y + bob, z = -p.d;
      if (p.fly > 0) { const e = p.fly * p.fly; x = MathUtils.lerp(p.fx, kx, e); y = MathUtils.lerp(p.fy, ky, e); z = MathUtils.lerp(p.fz, kz, e); }
      if (p.kind === 'jetpack') {
        const m = this.jetpackPickups[p.idx];
        if (m) { m.position.set(x, y, z); m.rotation.y = p.spin; }
      } else if (p.kind === 'board') {
        const m = this.boardPickups[p.idx];
        if (m) { m.position.set(x, y + 0.18, z); m.rotation.y = p.spin * 0.55; }
      } else if (p.kind === 'tarpan') this.itemPools.tarpan.set(p.idx, x, y, z, p.spin, 0.085);
      else this.itemPools[p.kind].set(p.idx, x, y, z, p.spin, p.kind === 'sneakers' ? 1.25 : ITEMS[p.kind].prop ? 1.6 : 1.15);
      if (n < 140 && p.d - this.d < 90) {
        const hp = this.haloPos; hp[n * 3] = x; hp[n * 3 + 1] = y + 0.35; hp[n * 3 + 2] = z;
        const c = p.power ? HALO.power : p.good ? HALO.good : HALO.bad;
        this.haloCol[n * 3] = c[0]; this.haloCol[n * 3 + 1] = c[1]; this.haloCol[n * 3 + 2] = c[2]; n++;
      }
    }
    const g = this.halos.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.setDrawRange(0, n);
  }

  placeHeroes(dt) {
    const p = this.p, k = this.kirill;
    k.object.position.set(p.x, p.y, -this.d);
    // нахил від швидкості зміни колії (пружина дає інерцію), кивок уперед при спотиканні, присідання при приземленні
    if (p.jetpackT > 0 && k.jetpackOn) {
      k.applyFlightPose?.({ vx: p.vx, bobPhase: this.time }, dt);
      if (p.boardT > 0 && k.boardOn) {
        k.applySkatePose?.({ grounded: false, slideT: 0, vx: p.vx, vy: 0 }, dt);
      }
    } else if (p.boardT > 0 && k.boardOn) {
      k.object.rotation.z = 0;
      k.object.rotation.x = p.stumbleT > 0 ? -Math.sin((0.55 - p.stumbleT) / 0.55 * Math.PI) * 0.45 : 0;
      k.applySkatePose?.({ grounded: p.ground, slideT: p.slideT, vx: p.vx, vy: p.vy }, dt);
    } else {
      k.object.rotation.z = MathUtils.clamp(-p.vx * 0.014, -0.22, 0.22);
      k.object.rotation.x = p.stumbleT > 0 ? -Math.sin((0.55 - p.stumbleT) / 0.55 * Math.PI) * 0.45 : 0;
    }
    k.object.scale.set(1 + p.landK * 0.08, 1 - p.landK * 0.1, 1 + p.landK * 0.08);
    const sy = this.shadowY(p);
    k.shadow.position.set(p.x, sy + 0.02, -this.d);
    const sh = MathUtils.clamp(1 - (p.y - sy) / 4, 0.3, 1); k.shadow.scale.setScalar(sh * (0.8 + (this.shownKg - 90) / 250));
    this.shownKg += (this.kg - this.shownKg) * Math.min(1, dt * 3);
    k.setWeight(this.shownKg);
    k.object.visible = !(p.invulnT > 0 && p.shieldT <= 0 && p.ironT <= 0 && this.state === 'run' && Math.floor(p.invulnT * 14) % 2 === 0);
    if (this.boostTrain.visible) {
      if (p.boostT > 0) {
        this.boostIn = Math.min(1, (this.boostIn || 0) + dt * 2.2);
        const e = 1 - (1 - this.boostIn) ** 3;
        this.boostTrain.position.set(p.x, 0, -this.d - 22 + (1 - e) * 40);
      } else {
        this.boostOut += dt;
        this.boostTrain.position.z -= (speedAt(this.d) + 12 * this.boostOut) * dt;
        this.boostTrain.position.x = MathUtils.lerp(this.boostTrain.position.x, LANES[p.lane === 1 ? 2 : 1], dt * 2);
        if (this.boostOut > 3) this.boostTrain.visible = false;
      }
    }
    const c = this.coach;
    if (this.boss?.controlsCoach() && this.state === 'run') {
      this.boss.placeCoach(dt);
      this.beam.visible = this.longShadow.visible = false;
      return;
    }
    if (this.boss?.active && this.boss.id === 2 && this.state === 'run') {
      c.object.visible = c.shadow.visible = false;
      this.beam.visible = this.longShadow.visible = false;
      return;
    }
    c.object.rotation.y = 0;
    const show = this.coachGap < 17 || this.state === 'dead';
    c.object.visible = show && this.state !== 'idle';
    if (show) {
      const gtaDead = this.state === 'dead';
      const gtaCoach = gtaDead && this.endReason === 'coach';
      if (!gtaDead) this.coachX = MathUtils.lerp(this.coachX ?? p.x, p.x, Math.min(1, dt * 2.5));
      const cy = gtaCoach && p.ground && p.y > 0.2 ? p.y : 0;
      const minGap = gtaCoach ? 0.75 : gtaDead ? 1.45 : 0.9;
      c.object.position.set(this.coachX, cy, -this.d + Math.max(minGap, this.coachGap));
      c.shadow.position.set(this.coachX, cy + 0.02, c.object.position.z);
      c.shadow.visible = c.object.visible;
    } else c.shadow.visible = false;
    const near = this.state === 'run' || this.state === 'dead' ? MathUtils.clamp((15 - this.coachGap) / 10, 0, 1) : 0;
    this.beamK += (near - this.beamK) * Math.min(1, dt * 3);
    const bk = this.beamK, on = bk > 0.02;
    this.beam.visible = this.longShadow.visible = on;
    if (on) {
      const t = performance.now() / 1000;
      this.beam.position.set(this.coachX ?? p.x, 0.04, -this.d + Math.max(0.9, this.coachGap));
      this.beam.rotation.y = this.reduced ? 0 : Math.sin(t * 2.3) * 0.09 + Math.sin(t * 5.1) * 0.02;
      this.beam.material.opacity = bk * 0.6;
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
    this.camIron = MathUtils.lerp(this.camIron || 0, p.ironT > 0 ? 1 : 0, snap ? 1 : Math.min(1, dt * 5));
    const portrait = cam.aspect < 0.8;
    const fov0 = portrait ? 66 : 58;

    if (snap || this.state !== 'dead' || this.reduced) cam.up.set(0, 1, 0);

    // «СПІЙМАВ!» / «ВРІЗАВСЯ!»: кінематографічний низький GTA-обліт з голландським нахилом і зумом
    if (this.state === 'dead' && !snap) {
      const ge = easeInOut(Math.min(1, this.endT / 0.78));
      this.camEnd = ge;
      const sideSign = p.lane === 2 ? -1 : p.lane === 0 ? 1 : (p.x > 0 ? -1 : 1);
      if (this.endReason === 'coach') {
        const cx = this.coachX ?? p.x;
        const cz = -this.d + Math.max(0.75, this.coachGap);
        const midX = (p.x + cx) * 0.5, midY = p.y + (portrait ? 1.02 : 0.84), midZ = (-this.d + cz) * 0.5;
        const startX = this.camX ?? p.x * 0.8, startY = (this.camY ?? p.y) + (portrait ? 5.0 : 4.9), startZ = -this.d + (portrait ? 8.8 : 8.6);
        const drift = this.endT * 0.22;
        const dstX = midX + sideSign * ((portrait ? 0.95 : 1.75) + drift * 0.35);
        const dstY = Math.max(p.y + 1.2, p.y + (portrait ? 1.52 : 1.38));
        const dstZ = -this.d - (portrait ? 4.05 : 3.25) - drift * 0.35;
        cam.position.set(MathUtils.lerp(startX, dstX, ge), MathUtils.lerp(startY, dstY, ge), MathUtils.lerp(startZ, dstZ, ge));
        if (!this.reduced) {
          const roll = ge * 0.095 * sideSign;
          cam.up.set(Math.sin(roll), Math.cos(roll), 0);
        }
        cam.lookAt(MathUtils.lerp(p.x * 0.6, midX, ge), MathUtils.lerp((this.camY ?? p.y) + 1.1, midY, ge), MathUtils.lerp(-this.d - 12, midZ, ge));
        this.fill.intensity = 1.65 * ge;
        this.fill.color.set(0xffe4bd);
        this.fill.position.set(dstX, dstY + 1.6, dstZ - 0.8);
        this.fill.target.position.set(midX, midY, midZ);
      } else {
        const startX = this.camX ?? p.x * 0.8, startY = (this.camY ?? p.y) + (portrait ? 5.0 : 4.9), startZ = -this.d + (portrait ? 8.8 : 8.6);
        const dstX = p.x + sideSign * ((portrait ? 1.9 : 2.1) + this.endT * 0.28);
        const dstY = Math.max(p.y + 1.25, p.y + 1.65 + this.endT * 0.25);
        const dstZ = -this.d + (portrait ? 4.8 : 4.2);
        cam.position.set(MathUtils.lerp(startX, dstX, ge), MathUtils.lerp(startY, dstY, ge), MathUtils.lerp(startZ, dstZ, ge));
        if (!this.reduced) {
          const roll = -ge * 0.085;
          cam.up.set(Math.sin(roll), Math.cos(roll), 0);
        }
        cam.lookAt(MathUtils.lerp(p.x * 0.6, p.x, ge), MathUtils.lerp((this.camY ?? p.y) + 1.1, p.y + 0.78, ge), MathUtils.lerp(-this.d - 12, -this.d, ge));
        this.fill.intensity = 1.35 * ge;
        this.fill.position.set(dstX, dstY + 1.4, dstZ + 1);
        this.fill.target.position.set(p.x, p.y + 0.78, -this.d);
      }
      if (!this.reduced && this.shake > 0) {
        this.shake -= dt; const s = this.shake * 0.45;
        cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s;
      }
      cam.fov = fov0 - ge * 8;
      cam.updateProjectionMatrix();
      return;
    }

    this.camEnd = snap ? 0 : MathUtils.lerp(this.camEnd || 0, 0, Math.min(1, dt * 3));
    let inTun = 0;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (o.kind === 'tunnel' && this.d >= o.dNear - 14 && this.d <= o.dFar + 14) { inTun = 1; break; }
    }
    this.camTunnel = snap ? inTun : MathUtils.lerp(this.camTunnel || 0, inTun, Math.min(1, dt * 4.5));
    const back = (portrait ? 8.8 : 8.6) + this.camBoost * 2.5 - this.camTunnel * 1.1 - this.camIron * 1.1;
    const up = (portrait ? 5.0 : 4.9) + this.camBoost * 1.6 - this.camTunnel * 1.25 - this.camIron * 0.65;
    // у стрибку камера тримається поверхні під ногами — стрибок видно на всю висоту
    const ty = (p.ground ? p.y : Math.min(p.y, this.shadowY(p))) * 0.75;
    this.camY = snap ? ty : MathUtils.lerp(this.camY ?? ty, ty, Math.min(1, dt * 5));
    const tx = p.x * 0.8;
    this.camX = snap ? tx : MathUtils.lerp(this.camX ?? tx, tx, Math.min(1, dt * 7));
    const rawY = this.camY + up - p.landK * 0.25;
    const camPosY = this.camTunnel > 0.05 ? Math.min(rawY, MathUtils.lerp(9.0, 4.95, this.camTunnel)) : rawY;
    cam.position.set(this.camX, camPosY, -this.d + back);
    let lx = p.x * 0.6, ly = this.camY + (portrait ? 0.9 : 1.2), lz = -this.d - 12;
    const k = this.state === 'idle' ? 0 : this.state === 'intro' && !this.reduced ? easeInOut(Math.min(1, this.introT / 1.05)) : 1;
    this.fill.intensity = (1 - k) * 1.8;
    this.fill.position.set(1.5, 3.2, -this.d - 7); this.fill.target.position.set(0, 1.2, -this.d);
    if (k < 1) {
      const hx = portrait ? 0.55 : -1.0, hy = portrait ? 2.05 : 2.5, hz = -this.d - (portrait ? 5.6 : 7.6);
      const tx2 = portrait ? 0.08 : -2.9, ty2 = portrait ? -1.45 : 1.35, tz2 = -this.d;
      cam.position.set(MathUtils.lerp(hx, cam.position.x, k), MathUtils.lerp(hy, cam.position.y, k), MathUtils.lerp(hz, cam.position.z, k));
      cam.position.x += Math.sin(k * Math.PI) * 3.2;
      lx = MathUtils.lerp(tx2, lx, k); ly = MathUtils.lerp(ty2, ly, k); lz = MathUtils.lerp(tz2, lz, k);
    }
    if (!this.reduced) {
      const t = performance.now() / 1000;
      cam.position.y += Math.sin(t * 0.7) * 0.05;
      if (this.shake > 0) { this.shake -= dt; const s = this.shake * 0.5; cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; }
    }
    cam.lookAt(lx, ly, lz);
    const targetRoll = !this.reduced && this.state === 'run'
      ? MathUtils.clamp(-p.vx * (p.boardT > 0 ? 0.005 : 0.0032) + (this.activeWind ? this.activeWind.dir * 0.022 : 0), -0.055, 0.055)
      : 0;
    this.camRoll = snap ? targetRoll : MathUtils.lerp(this.camRoll || 0, targetRoll, Math.min(1, dt * 6));
    cam.rotation.z += this.camRoll;
    if (this.wireMat) { const a = MathUtils.clamp((6.3 - cam.position.y) / 0.9, 0, 1); this.wireMat.opacity = a; this.world.wires.visible = a > 0.02; }
    cam.fov = fov0 + this.camBoost * (this.reduced ? 0 : 8) + (this.state === 'run' && !this.reduced ? Math.min(4, (this.speed || 0) - 12) * 0.5 : 0);
    cam.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- фінали
  crash(o) {
    const p = this.p;
    if (p.hearts > 0) { // «Друге дихання» рятує і при зіткненні з вагоном/перешкодою
      p.hearts--; this.stats.hearts++;
      if (o) o.hit = true;
      this.clearAhead(32, false);
      this.coachGap = Math.max(this.coachGap, 15);
      p.invulnT = 1.8; p.speedK = 1.1; p.stumbleT = 0; p.slideT = 0;
      this.shake = 0.35;
      sfx.power(); vibrate([30, 30, 60]);
      this.burst(p.x, p.y + 1.1, -this.d, 0xff4d6a, 24, 4.8, 5.2);
      this.triggerRing(p.x, p.y + 0.12, -this.d, 0xff4d6a);
      this.say('second');
      this.emit('popup', { text: 'Врятувався!', kind: 'power', label: 'друге дихання' });
      this.emit('heart', { n: p.hearts, used: true });
      return;
    }
    if (this.testGodMode) {
      this.virtualDeaths.push({ reason: 'crash', obstacle: o?.kind, d: Math.round(this.d), lap: this.expressLap, kg: Math.round(this.lostKg * 10) / 10, boss: this.boss.active ? this.boss.id : 0 });
      if (o) o.hit = true;
      this.clearAhead(28, false);
      p.invulnT = 1.4;
      return;
    }
    this.state = 'dead'; this.endT = 0; this.endReason = 'crash'; this.crashO = o;
    this.coachCommanded = false; this.squatStarted = false;
    this.p.slideT = 0; this.p.stumbleT = 0; this.p.boardT = 0; this.p.jetpackT = 0; this.p.ironT = 0; this.boardSparkT = 0;
    this.kirill.setJetpack?.(false); this.kirill.setIronGlow?.(false); this.kirill.setHoverboard?.(false);
    this.kirill.play('Fall', { fade: 0.08 });
    this.shake = 0.6; sfx.crash(); sfx.busted('crash'); vibrate([80, 40, 120]);
    sfx.rumble(0);
    this.emit('busted', { reason: 'crash', obstacle: o?.kind });
    this.emit('crash', { obstacle: o?.kind });
  }

  caught() {
    if (this.state !== 'run') return;
    const p = this.p;
    if (p.hearts > 0) { // «Друге дихання»: вирвався з рук тренера
      p.hearts--; this.stats.hearts++;
      this.coachGap = 16; p.invulnT = 1.5; p.speedK = 1.15; p.stumbleT = 0;
      sfx.power(); vibrate([30, 30, 60]);
      this.say('second');
      this.emit('popup', { text: 'Вирвався!', kind: 'power', label: 'друге дихання' });
      this.emit('heart', { n: p.hearts, used: true });
      return;
    }
    if (this.testGodMode) {
      this.virtualDeaths.push({ reason: 'coach', d: Math.round(this.d), lap: this.expressLap, kg: Math.round(this.lostKg * 10) / 10, boss: this.boss.active ? this.boss.id : 0 });
      this.coachGap = 14; p.invulnT = 1.2;
      return;
    }
    this.state = 'dead'; this.endT = 0; this.endReason = 'coach';
    this.coachCommanded = false; this.squatStarted = false;
    p.stumbleT = 0; p.slideT = 0; p.boardT = 0; p.jetpackT = 0; p.ironT = 0; this.boardSparkT = 0;
    this.kirill.setJetpack?.(false); this.kirill.setIronGlow?.(false); this.kirill.setHoverboard?.(false);
    this.kirill.play('Caught', { fade: 0.12 });
    this.shake = 0.32;
    sfx.busted('coach'); sfx.whistle(); vibrate([70, 40, 90]); sfx.rumble(0);
    this.emit('busted', { reason: 'coach' });
  }

  skipEnd() {
    if ((this.state !== 'dead' && this.state !== 'finish') || this.endSent || this.endT < 0.45) return;
    this.endSent = true;
    this.emit('end', { ...this.result, reason: this.state === 'finish' ? 'finish' : this.endReason });
  }

  finish() {
    this.state = 'finish'; this.endT = 0;
    this.p.boardT = 0; this.p.jetpackT = 0; this.p.ironT = 0; this.boardSparkT = 0;
    this.kirill.setJetpack?.(false); this.kirill.setIronGlow?.(false); this.kirill.setHoverboard?.(false);
    this.kirill.play('Celebrate', { fade: 0.3 });
    sfx.finish(); sfx.rumble(0); vibrate([30, 60, 30, 60, 90]);
    this.emit('arrive', this.result);
  }

  updateEnd(dt, simDt = dt) {
    this.endT += dt;
    const p = this.p;
    if (this.state === 'dead') {
      if (p.y > 0 && !p.ground) {
        // вдарився згори об кузов — лишається на ньому, а не падає крізь вагон на землю
        const o = this.crashO, top = o?.kind === 'train' && this.d > o.dNear + 0.3 && this.d < o.dFar ? this.topAt(o, this.d) : 0;
        const floor = Math.max(p.y > top - 1.3 ? top : 0, this.groundAt(p.lane, this.d, p.y));
        const fallDt = dt * 0.55;
        p.vy -= G * fallDt; p.y = Math.max(floor, p.y + p.vy * fallDt);
        if (p.y <= floor) { p.ground = true; p.vy = 0; }
      }
      if (this.endReason === 'coach') {
        const sideSign = p.lane === 2 ? -1 : p.lane === 0 ? 1 : (p.x > 0 ? -1 : 1);
        const targetCoachX = p.x + sideSign * 0.95;
        this.coachGap = Math.max(0.75, this.coachGap - dt * 11);
        this.coachX = MathUtils.lerp(this.coachX ?? p.x, targetCoachX, Math.min(1, dt * 5.5));
        if (this.endT >= 0.48 && !this.coachCommanded) {
          this.coachCommanded = true;
          this.coach.play('Wave', { fade: 0.2 });
        }
        if (this.endT >= 1.05 && !this.squatStarted) {
          this.squatStarted = true;
          this.kirill.play('Squat', { fade: 0.2, timeScale: 1.15 });
        }
      } else {
        const sideSign = p.lane === 2 ? -1 : p.lane === 0 ? 1 : (p.x > 0 ? -1 : 1);
        this.coachGap = Math.max(1.45, this.coachGap - dt * 9);
        this.coachX = MathUtils.lerp(this.coachX ?? p.x, p.x + sideSign * 1.05, Math.min(1, dt * 4.5));
        if (this.coachGap <= 1.5 && this.coach.current !== this.coach.actions.Wave) this.coach.play('Wave', { fade: 0.3 });
      }
      p.landK = 0; p.vx = 0;
      this.placeHeroes(simDt);
      const sideSign = p.lane === 2 ? -1 : p.lane === 0 ? 1 : (p.x > 0 ? -1 : 1);
      this.coach.object.rotation.y = faceYaw(p.x - this.coachX, -this.coachGap);
      if (this.endReason === 'coach' && this.squatStarted) this.kirill.object.rotation.y = faceYaw(sideSign * 0.55, -1.15);
      const dur = this.reduced ? 1.5 : (this.endReason === 'coach' ? 2.85 : 2.35);
      if (this.endT > dur && !this.endSent) { this.endSent = true; this.emit('end', { ...this.result, reason: this.endReason }); }
    } else {
      const v = Math.max(0, speedAt(this.d) * (1 - this.endT / 1.2));
      this.d += v * dt; this.coachGap += dt * 12;
      if (this.endT > 1.6 && !this.endSent) { this.endSent = true; this.emit('end', { ...this.result, reason: 'finish' }); }
      p.landK = 0; p.vx = 0;
      this.placeHeroes(simDt);
    }
  }

  adaptQuality(dt) {
    if (this.paused || this.state === 'idle' || dt > 0.1) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 60) return;
    let sum = 0; for (const t of this.frameTimes) sum += t;
    const avg = sum / this.frameTimes.length;
    this.frameTimes.length = 0;
    this.lowFor = avg > 1 / 45 ? this.lowFor + 1 : 0;
    if (this.lowFor === 1) {
      if (this.renderer.shadowMap.enabled || !this.bloomOff) {
        this.renderer.shadowMap.enabled = false;
        this.bloomOff = true;
        GRADE.bloom.value = 0;
        this.world.setSnow?.(false);
      }
    } else if (this.lowFor >= 2) {
      this.lowFor = 0;
      if (this.dpr > 0.85) {
        this.dpr = this.dpr > 1 ? 1 : 0.85;
        this.renderer.setPixelRatio(this.dpr); this.resize();
      }
      if (this.fxaa) {
        this.fxaa = null;
      }
    }
  }

  // Прогрів під завантаженням: шейдери (compileAsync) і буфери — по одному мешу з поступками потоку.
  async warm() {
    const pause = () => new Promise((r) => setTimeout(r, 0));
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const units = [];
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
    this.draw();
  }

  draw() { if (this.fxaa) this.fxaa.render(this.scene, this.camera); else this.renderer.render(this.scene, this.camera); }

  burst(x, y, z, hex, count = 14, spread = 3.2, up = 4.2) {
    if (this.reduced || !this.fxPoints) return;
    const c = this.fxTmpC.setHex(hex), N = this.fxN;
    for (let k = 0; k < count; k++) {
      const i = this.fxCursor;
      this.fxCursor = (i + 1) % N;
      const i3 = i * 3, ang = Math.random() * Math.PI * 2, sp = (0.35 + Math.random() * 0.65) * spread;
      this.fxPos[i3] = x + (Math.random() - 0.5) * 0.35;
      this.fxPos[i3 + 1] = y + (Math.random() - 0.5) * 0.25;
      this.fxPos[i3 + 2] = z + (Math.random() - 0.5) * 0.35;
      this.fxVel[i3] = Math.cos(ang) * sp;
      this.fxVel[i3 + 1] = (0.4 + Math.random() * 0.6) * up;
      this.fxVel[i3 + 2] = Math.sin(ang) * sp;
      this.fxBase[i3] = c.r; this.fxBase[i3 + 1] = c.g; this.fxBase[i3 + 2] = c.b;
      this.fxCol[i3] = c.r; this.fxCol[i3 + 1] = c.g; this.fxCol[i3 + 2] = c.b;
      this.fxLife[i] = this.fxMax[i] = 0.42 + Math.random() * 0.25;
    }
  }

  updateFx(dt) {
    if (!this.fxPoints) return;
    let active = false;
    for (let i = 0; i < this.fxN; i++) {
      if (this.fxLife[i] <= 0) continue;
      active = true;
      this.fxLife[i] -= dt;
      const i3 = i * 3;
      if (this.fxLife[i] <= 0) {
        this.fxPos[i3 + 1] = -999;
        this.fxCol[i3] = this.fxCol[i3 + 1] = this.fxCol[i3 + 2] = 0;
        continue;
      }
      this.fxVel[i3 + 1] -= 11 * dt;
      this.fxPos[i3] += this.fxVel[i3] * dt;
      this.fxPos[i3 + 1] += this.fxVel[i3 + 1] * dt;
      this.fxPos[i3 + 2] += this.fxVel[i3 + 2] * dt;
      const k = this.fxLife[i] / this.fxMax[i];
      this.fxCol[i3] = this.fxBase[i3] * k;
      this.fxCol[i3 + 1] = this.fxBase[i3 + 1] * k;
      this.fxCol[i3 + 2] = this.fxBase[i3 + 2] * k;
    }
    if (active) {
      const g = this.fxPoints.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
    }
  }

  triggerRing(x, y, z, hex = 0xffd23f) {
    if (this.reduced) return;
    this.shockRing.position.set(x, y, z);
    this.shockRing.material.color.setHex(hex);
    this.shockRing.visible = true;
    this.shockT = 0.001;
  }

  updateShockAndTrail(dt) {
    if (this.shockT > 0) {
      this.shockT += dt * 2.4;
      if (this.shockT >= 1) {
        this.shockT = 0;
        this.shockRing.visible = false;
      } else {
        const s = MathUtils.lerp(0.55, 7.6, 1 - (1 - this.shockT) ** 2);
        this.shockRing.scale.setScalar(s);
        this.shockRing.material.opacity = (1 - this.shockT) * 0.85;
        this.shockRing.position.z = -this.d;
      }
    }

    const p = this.p;
    const showTrail = this.state === 'run' && !this.reduced && (p.ironT > 0 || p.boostT > 0 || p.airJumps > 0 || this.skin === 'neon' || this.skin === 'gold' || this.skin === 'christmas');
    this.trailMesh.visible = showTrail;
    if (!showTrail) return;

    for (let i = this.trailN - 1; i > 0; i--) this.trailPts[i].copy(this.trailPts[i - 1]);
    this.trailPts[0].set(p.x, p.y + (p.slideT > 0 ? 0.35 : 0.72), -this.d + 0.15);
    const half = p.ironT > 0 ? 0.42 : p.boostT > 0 ? 0.55 : 0.22;
    this.trailMat.color.setHex(p.ironT > 0 || this.skin === 'gold' ? 0xffd23f : p.boostT > 0 ? 0xff9f43 : this.skin === 'christmas' ? 0xfff2c2 : 0x00f5d4);
    this.trailMat.opacity = p.ironT > 0 ? 0.34 : p.boostT > 0 ? 0.30 : 0.20;
    for (let i = 0; i < this.trailN; i++) {
      const k = 1 - i / (this.trailN - 1);
      const w = half * k;
      const pt = this.trailPts[i], o = i * 6;
      this.trailPos[o] = pt.x - w; this.trailPos[o + 1] = pt.y; this.trailPos[o + 2] = pt.z;
      this.trailPos[o + 3] = pt.x + w; this.trailPos[o + 4] = pt.y; this.trailPos[o + 5] = pt.z;
    }
    this.trailMesh.geometry.attributes.position.needsUpdate = true;
  }

  updateDynamicLights(dt) {
    const p = this.p, d = this.d;
    // 1. Хроматична аберація та Bloom за подіями
    const targetAb = p.boostT > 0 ? 0.48 : p.ironT > 0 ? 0.55 : this.hitStop > 0 ? 0.85 : 0;
    GRADE.ab.value = MathUtils.lerp(GRADE.ab.value, targetAb, Math.min(1, dt * 8));
    if (!this.bloomOff) {
      GRADE.bloom.value = (p.ironT > 0 || this.boss.active || this.darkK > 0.25) ? 0.62 : 0.44;
    }

    // 2. Динамічне світло біля Кирила (ліхтар у Сліпому перегоні або аура Залізної волі)
    if (p.ironT > 0) {
      this.heroLight.color.setHex(0xffd23f);
      this.heroLight.intensity = 6.5;
      this.heroLight.position.set(p.x, p.y + 1.8, -d - 1.5);
    } else if (this.darkK > 0.15) {
      this.heroLight.color.setHex(0xfff0cc);
      this.heroLight.intensity = 5.2 * this.darkK;
      this.heroLight.position.set(p.x, p.y + 1.6, -d - 6.0);
    } else if (this.skin === 'neon') {
      this.heroLight.color.setHex(0x00f5d4);
      this.heroLight.intensity = 2.4;
      this.heroLight.position.set(p.x, p.y + 1.4, -d - 0.8);
    } else {
      this.heroLight.intensity = 0;
    }

    // 3. Світло блискавки, боса або зустрічного потяга
    if (this.lightning && this.lightning.struck && this._lightningFlashT > 0) {
      const fk = this._debugLightHold ? 1 : MathUtils.clamp(this._lightningFlashT / 0.32, 0, 1);
      this.actionLight.color.setHex(0x9ef8ff);
      this.actionLight.intensity = 9.0 * fk;
      this.actionLight.position.set(LANES[this.lightning.lane], 5.0, -this.lightning.d);
      return;
    }
    const bLight = this.boss.getLightSpec();
    if (bLight) {
      this.actionLight.color.setHex(bLight.color);
      this.actionLight.intensity = bLight.intensity;
      this.actionLight.position.set(bLight.x, bLight.y, bLight.z);
    } else {
      let bestTrain = null, bestDz = 45;
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.kind === 'train' && o.s < 0 && o.dNear > d - 2 && o.dNear - d < bestDz) {
          bestDz = o.dNear - d; bestTrain = o;
        }
      }
      if (bestTrain) {
        this.actionLight.color.setHex(0xfff0cc);
        this.actionLight.intensity = 5.0 * (1 - bestDz / 45);
        this.actionLight.position.set(LANES[bestTrain.lane], 2.2, -bestTrain.dNear + 1.2);
      } else {
        this.actionLight.intensity = 0;
      }
    }
  }

  dispose() { this.renderer.setAnimationLoop(null); this.renderer.dispose(); }
}

const SHOUTS = ['КИРИЛЕ!!!', 'СТІЙ!', 'ПОВЕРНИСЬ!', 'ДЕ МІЙ ХОТ-ДОГ?!', 'ПРИСІДАННЯ ЧЕКАЮТЬ!', 'Я ВСЕ БАЧУ!'];

function beamTexture() {
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const f = y / (H - 1);
    const w = 0.08 + (1 - f) * 0.42, a = Math.pow(f, 0.7) * Math.min(1, (1 - f) * 8);
    for (let x = 0; x < W; x++) {
      const u = (x / (W - 1) - 0.5) / w, v = Math.max(0, 1 - u * u) ** 2 * a;
      const i = (y * W + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = v * 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

function weakGpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !name || /intel/i.test(name);
  } catch { return true; }
}

function paintTarpanPlate(mesh, nick) {
  const { canvas, tex } = mesh.userData;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#091324';
  ctx.beginPath(); ctx.roundRect(0, 0, w, h, 22); ctx.fill();
  ctx.strokeStyle = '#00F5D4'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.roundRect(6, 6, w - 12, h - 12, 16); ctx.stroke();
  ctx.strokeStyle = '#FFD23F'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(14, 14, w - 28, h - 28, 12); ctx.stroke();
  ctx.fillStyle = '#FFD23F';
  ctx.font = "800 34px 'Fixel Text', 'Fixel Display', sans-serif";
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('👑 ТАРПАН', 38, h / 2 + 2);
  ctx.fillStyle = '#00F5D4';
  ctx.font = "800 58px 'Fixel Display', sans-serif";
  let t = String(nick || '');
  const maxW = w - 310;
  while (t.length > 1 && ctx.measureText(t + (t === nick ? '' : '…')).width > maxW) t = t.slice(0, -1);
  ctx.fillText(t === nick ? nick : `${t}…`, 270, h / 2 + 2);
  tex.needsUpdate = true;
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const faceYaw = (dx, dz) => Math.atan2(-dx, -dz);
const HALO = { good: [0.21, 0.88, 0.55], bad: [1.0, 0.33, 0.27], power: [1.0, 0.82, 0.25] };
const r3 = (a) => a[Math.floor(Math.random() * a.length)];
export const fmtDelta = (kg) => `${kg < 0 ? '−' : '+'}${Math.abs(kg).toFixed(1).replace('.', ',')} кг`;
