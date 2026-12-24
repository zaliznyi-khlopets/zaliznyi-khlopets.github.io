// Кирилл (kirill.glb — по скану, S3b) и вымышленный тренер (coach.glb — прежняя мультяшная модель S3 с обычным лицом):
// худой (heavy = 0), красный костюм, кепка, свисток. Скелет и клипы у обоих одинаковые.
import {
  AnimationMixer, LoopOnce, Mesh, Group, ConeGeometry, TorusGeometry,
  PlaneGeometry, MeshBasicMaterial, AdditiveBlending, MathUtils, Color, Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLOW } from './world.js';
import { PAINT_LIFT, RIM } from './kit.js';
import { WINTER } from '../season.js';
import { BASE_MODEL_YAW, DECK_TOP_Y, SKATE_RIDE_SQUAT_T, SKATE_TUCK_SQUAT_T, computeSkatePose } from './skate.js';
import { computeGearFit, computeFlightPose, JETPACK_FLIGHT_CLIP_T } from './gear.js';

const ONCE = ['Jump', 'Slide', 'StrafeL', 'StrafeR', 'Fall', 'GetUp', 'Caught', 'Eat'];
const CLOTH_MATS = new Set(['M_Shirt', 'M_Shorts', 'M_Sock', 'M_Shoe', 'M_Sole']);
const RIM_U = { value: RIM.color };
const LIFT_U = PAINT_LIFT;

function applyHeroLighting(mat) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uLift = LIFT_U;
    s.uniforms.uRim = RIM_U;
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform float uLift;\nuniform vec3 uRim;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	totalEmissiveRadiance += diffuseColor.rgb * (uLift * 0.36);
	float rimF = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
	totalEmissiveRadiance += uRim * (rimF * rimF * rimF) * 0.55;`);
  };
  mat.customProgramCacheKey = () => 'hero-rim';
}

export async function loadHeroes(url, onProgress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [gltf, coach] = await Promise.all([loader.loadAsync(url, onProgress), loader.loadAsync(url.replace('kirill', 'coach'))]);
  return { kirill: new Actor(gltf.scene, gltf.animations), coach: makeCoach(coach) };
}

function makePrimeAura() {
  const g = new Group();
  const r1 = new Mesh(
    new TorusGeometry(0.70, 0.016, 8, 40), // vfx-only
    new MeshBasicMaterial({ color: '#00F5D4', transparent: true, opacity: 0.56, blending: AdditiveBlending, depthWrite: false }),
  );
  r1.rotation.set(Math.PI * 0.40, 0.28, 0);
  r1.position.y = 0.78;
  const r2 = new Mesh(
    new TorusGeometry(0.84, 0.014, 8, 40), // vfx-only
    new MeshBasicMaterial({ color: '#FFD23F', transparent: true, opacity: 0.52, blending: AdditiveBlending, depthWrite: false }),
  );
  r2.rotation.set(-Math.PI * 0.36, -0.32, 0);
  r2.position.y = 0.88;
  const baseRing = new Mesh(
    new TorusGeometry(0.62, 0.011, 6, 40), // vfx-only
    new MeshBasicMaterial({ color: '#00F5D4', transparent: true, opacity: 0.42, blending: AdditiveBlending, depthWrite: false }),
  );
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 0.05;
  const disc = new Mesh(
    new PlaneGeometry(2.35, 2.35), // vfx-only
    new MeshBasicMaterial({ map: GLOW, color: '#00BFA6', transparent: true, opacity: 0.28, blending: AdditiveBlending, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.035;
  g.add(r1, r2, baseRing, disc);
  g.userData = { r1, r2, baseRing, disc };
  g.visible = false;
  return g;
}

function makeVipHalo() {
  const g = new Group();
  const outer = new Mesh(
    new TorusGeometry(0.66, 0.014, 8, 40), // vfx-only
    new MeshBasicMaterial({ color: '#FFD23F', transparent: true, opacity: 0.62, blending: AdditiveBlending, depthWrite: false }),
  );
  outer.rotation.x = Math.PI / 2;
  outer.position.y = 0.05;
  const inner = new Mesh(
    new TorusGeometry(0.56, 0.009, 6, 36), // vfx-only
    new MeshBasicMaterial({ color: '#FFE999', transparent: true, opacity: 0.40, blending: AdditiveBlending, depthWrite: false }),
  );
  inner.rotation.set(Math.PI * 0.44, 0.18, 0);
  inner.position.y = 0.72;
  const disc = new Mesh(
    new PlaneGeometry(2.05, 2.05), // vfx-only
    new MeshBasicMaterial({ map: GLOW, color: '#E8A818', transparent: true, opacity: 0.26, blending: AdditiveBlending, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.035;
  g.add(outer, inner, disc);
  g.userData = { outer, inner, disc };
  g.visible = false;
  return g;
}

function makeArmorDisc() {
  const disc = new Mesh(
    new PlaneGeometry(2.5, 2.5), // vfx-only
    new MeshBasicMaterial({ map: GLOW, color: '#00F5D4', transparent: true, opacity: 0.65, blending: AdditiveBlending, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.04;
  disc.visible = false;
  return disc;
}

function makeArmorVentVfx() {
  const g = new Group();
  const thrusterMat = new MeshBasicMaterial({ color: '#00F5D4', transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const coneGeo = new ConeGeometry(0.052, 0.34, 10); // vfx-only
  coneGeo.rotateX(Math.PI);
  const jetL = new Mesh(coneGeo, thrusterMat); jetL.position.set(-0.13, -0.32, 0.095);
  const jetR = new Mesh(coneGeo, thrusterMat); jetR.position.set(0.13, -0.32, 0.095);
  g.add(jetL, jetR);
  g.userData = { jetL, jetR };
  return g;
}

function makeJetpackVfx() {
  const g = new Group();
  const flameMat = new MeshBasicMaterial({ color: '#00F5D4', transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const coreMat = new MeshBasicMaterial({ color: '#FFF4C8', transparent: true, opacity: 0.92, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const coneOuter = new ConeGeometry(0.095, 0.92, 10); coneOuter.rotateX(Math.PI); // vfx-only
  const coneInner = new ConeGeometry(0.048, 0.52, 8); coneInner.rotateX(Math.PI); // vfx-only
  const fL = new Mesh(coneOuter, flameMat); fL.position.set(-0.148, -0.74, 0.118);
  const fR = new Mesh(coneOuter, flameMat); fR.position.set(0.148, -0.74, 0.118);
  const iL = new Mesh(coneInner, coreMat); iL.position.set(-0.148, -0.56, 0.118);
  const iR = new Mesh(coneInner, coreMat); iR.position.set(0.148, -0.56, 0.118);
  g.add(fL, fR, iL, iR);
  g.userData = { fL, fR, iL, iR };
  return g;
}

let railSkatePromise = null;
let jetpackPromise = null;
let ironArmorPromise = null;
let heroPropsPromise = null;

function prepareGearModel(root, neonNames, accentNames = []) {
  const neonMats = [];
  const neonSet = new Set(neonNames);
  const accentSet = new Set(accentNames);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const srcMats = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = srcMats.map((m) => {
      if (!m) return m;
      const cm = m.clone();
      if (neonSet.has(cm.name)) {
        cm.toneMapped = false;
        if (cm.emissive) cm.emissiveIntensity = 1.7;
        neonMats.push(cm);
      } else if (accentSet.has(cm.name)) {
        if (cm.emissive) cm.emissiveIntensity = 0.45;
      }
      return cm;
    });
    o.material = Array.isArray(o.material) ? cloned : cloned[0];
  });
  return { root, neonMats };
}

function prepareSkateModel(root) {
  return prepareGearModel(root, ['M_SkateNeon'], ['M_SkateStripe']);
}

export function loadRailSkate(url = '/models/rail_skate.glb') {
  if (!railSkatePromise) {
    const loader = new GLTFLoader();
    railSkatePromise = loader.loadAsync(url).then((gltf) => gltf.scene);
  }
  return railSkatePromise;
}

export function loadJetpack(url = '/models/jetpack.glb') {
  if (!jetpackPromise) {
    const loader = new GLTFLoader();
    jetpackPromise = loader.loadAsync(url).then((gltf) => gltf.scene);
  }
  return jetpackPromise;
}

export function loadIronArmor(url = '/models/iron_armor.glb') {
  if (!ironArmorPromise) {
    const loader = new GLTFLoader();
    ironArmorPromise = loader.loadAsync(url).then((gltf) => gltf.scene);
  }
  return ironArmorPromise;
}

export function loadHeroProps(url = '/models/hero_props.glb') {
  if (!heroPropsPromise) {
    const loader = new GLTFLoader();
    heroPropsPromise = loader.loadAsync(url).then((gltf) => gltf.scene);
  }
  return heroPropsPromise;
}

class Actor {
  constructor(root, clips, { hat = true } = {}) {
    this.object = new Group();
    this.model = root;
    this.model.rotation.y = Math.PI; // модель смотрит в +Z, бежим в −Z
    this.object.add(this.model);
    this.meshes = [];
    this.clothMats = {};
    this.skinId = 'default';
    this.ironOn = false;
    this.jetpackOn = false;
    this.boardOn = false;
    this.currentKg = 190;
    this.boardNeonMats = [];
    this.jetpackNeonMats = [];
    this.armorNeonMats = [];
    this.boardYawCurrent = BASE_MODEL_YAW;
    this.headBone = null;
    root.traverse((o) => {
      if (o.isBone && o.name === 'Head') this.headBone = o;
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = true;
      o.receiveShadow = true;
      if (o.morphTargetDictionary?.heavy !== undefined) this.meshes.push(o);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if (!m || !CLOTH_MATS.has(m.name)) return;
        if (m.name === 'M_Shirt') m.roughness = 0.62;
        else if (m.name === 'M_Shorts') m.roughness = 0.72;
        else if (m.name === 'M_Shoe') m.roughness = 0.36;
        else if (m.name === 'M_Sole') m.roughness = 0.55;
        applyHeroLighting(m);
        if (!this.clothMats[m.name]) {
          this.clothMats[m.name] = {
            mat: m,
            color: m.color ? m.color.clone() : new Color(0xffffff),
            emissive: m.emissive ? m.emissive.clone() : new Color(0x000000),
            roughness: m.roughness ?? 0.6,
            metalness: m.metalness ?? 0.0,
          };
        }
      });
    });
    if (hat && this.headBone) {
      if (WINTER) {
        this.santaHat = new Group();
        this.object.add(this.santaHat);
      }
      this.crown = new Group();
      this.crown.visible = false;
      this.object.add(this.crown);
      loadHeroProps().then((tpl) => {
        if (this.santaHat) {
          const node = tpl.getObjectByName('SantaHat');
          if (node) {
            const { root: sRoot } = prepareGearModel(node.clone(true), [], ['M_PropGold']);
            this.santaHat.add(sRoot);
          }
        }
        if (this.crown) {
          const node = tpl.getObjectByName('PrimeCrown');
          if (node) {
            const { root: cRoot } = prepareGearModel(node.clone(true), ['M_PrimeCyan'], ['M_CrownGold', 'M_PrimeAmber']);
            this.crown.add(cRoot);
          }
        }
      }).catch((e) => console.warn('hero_props load failed', e));
      // gearRoot lives inside this.model rotated by PI so its +Z always points out Kirill's BACK (even during sideways skate stance & flight!)
      this.gearRoot = new Group();
      this.gearRoot.rotation.y = Math.PI;
      this.model.add(this.gearRoot);

      this.ironDisc = makeArmorDisc();
      this.object.add(this.ironDisc);
      this.ironArmor = new Group();
      this.ironArmor.visible = false;
      const ventVfx = makeArmorVentVfx();
      this.ironArmor.add(ventVfx);
      this.ironArmor.userData = { ...ventVfx.userData, disc: this.ironDisc };
      this.gearRoot.add(this.ironArmor);

      this.ironHelmet = new Group();
      this.ironHelmet.visible = false;
      this.ironArmor.userData.helmet = this.ironHelmet;
      this.object.add(this.ironHelmet);

      loadIronArmor().then((tpl) => {
        if (!this.ironArmor || !this.ironHelmet) return;
        const clone = tpl.clone(true);
        const { neonMats } = prepareGearModel(clone, ['M_ArmorArc'], ['M_ArmorGold']);
        this.armorNeonMats = neonMats;
        const torsoNode = clone.getObjectByName('IronTorso');
        const helmetNode = clone.getObjectByName('IronHelmet');
        if (torsoNode) this.ironArmor.add(torsoNode);
        if (helmetNode) this.ironHelmet.add(helmetNode);
        this.applyGearFit();
      }).catch((e) => console.warn('iron_armor load failed', e));

      this.jetpack = new Group();
      this.jetpack.visible = false;
      const jpVfx = makeJetpackVfx();
      this.jetpack.add(jpVfx);
      this.jetpack.userData = { ...jpVfx.userData };
      this.gearRoot.add(this.jetpack);

      loadJetpack().then((tpl) => {
        if (!this.jetpack) return;
        const { root: jpScene, neonMats } = prepareGearModel(tpl.clone(true), ['M_JetNeon'], ['M_JetGold']);
        this.jetpackNeonMats = neonMats;
        this.jetpack.add(jpScene);
        this.applyGearFit();
      }).catch((e) => console.warn('jetpack load failed', e));

      this.applyGearFit();
      this.hoverboard = new Group();
      this.hoverboard.visible = false;
      this.object.add(this.hoverboard);
      loadRailSkate().then((tpl) => {
        if (!this.hoverboard) return;
        const { root: skateScene, neonMats } = prepareSkateModel(tpl.clone(true));
        this.boardNeonMats = neonMats;
        this.hoverboard.add(skateScene);
      }).catch((e) => console.warn('rail_skate load failed', e));
      this.primeAura = makePrimeAura();
      this.object.add(this.primeAura);
      this.vipHalo = makeVipHalo();
      this.object.add(this.vipHalo);
      this.auraT = 0;
      const hv = new Vector3();
      this.updateProps = () => {
        this.headBone.getWorldPosition(hv); this.object.worldToLocal(hv);
        const headYaw = this.boardOn ? this.model.rotation.y : BASE_MODEL_YAW;
        if (this.santaHat) {
          this.santaHat.position.set(hv.x, hv.y + 0.178, hv.z - 0.020);
          this.santaHat.rotation.set(-0.06, headYaw, 0);
        }
        if (this.crown) {
          this.crown.position.set(hv.x, hv.y + 0.188, hv.z - 0.018);
          this.crown.rotation.set(-0.04, headYaw, 0);
        }
        if (this.ironHelmet) {
          const fit = computeGearFit({ kg: this.currentKg, ironOn: this.ironOn, jetpackOn: this.jetpackOn });
          this.ironHelmet.position.set(hv.x, hv.y + fit.helmet.offsetY, hv.z + fit.helmet.offsetZ);
          this.ironHelmet.rotation.set(0, headYaw - BASE_MODEL_YAW, 0);
        }
      };
    }
    this.mixer = new AnimationMixer(root);
    this.actions = Object.fromEntries(clips.map((c) => [c.name, this.mixer.clipAction(c)]));
    for (const n of ONCE) if (this.actions[n]) { this.actions[n].setLoop(LoopOnce); this.actions[n].clampWhenFinished = true; }
    this.current = null;
    // тень-подложка (контактне затемнення під взуттям поруч із реальною картою тіней)
    const shadow = new Mesh(new PlaneGeometry(1.5, 1.5), new MeshBasicMaterial({ map: GLOW, color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 1;
    this.shadow = shadow;
  }

  applyClothingLook() {
    for (const [name, b] of Object.entries(this.clothMats)) {
      const m = b.mat;
      m.color.copy(b.color);
      if (m.emissive) m.emissive.copy(b.emissive);
      m.roughness = b.roughness;
      m.metalness = b.metalness;
      if (this.skinId === 'neon') {
        if (name === 'M_Shoe' || name === 'M_Sole') { m.color.set('#00F5D4'); if (m.emissive) m.emissive.set('#00483f'); }
        else if (name === 'M_Shorts') m.color.set('#0C1B3A');
        else if (name === 'M_Shirt') { m.color.set('#00B8A9'); if (m.emissive) m.emissive.set('#00302b'); }
      } else if (this.skinId === 'gold') {
        if (name === 'M_Shirt' || name === 'M_Shoe') { m.color.set('#FFD23F'); m.metalness = 0.55; m.roughness = 0.28; if (m.emissive) m.emissive.set('#4d3600'); }
        else if (name === 'M_Shorts') m.color.set('#141A2C');
      } else if (this.skinId === 'christmas') {
        if (name === 'M_Shirt') { m.color.set('#C9242B'); if (m.emissive) m.emissive.set('#38080a'); }
        else if (name === 'M_Shorts') m.color.set('#0E1C3D');
        else if (name === 'M_Shoe') { m.color.set('#FFD23F'); m.metalness = 0.35; if (m.emissive) m.emissive.set('#3a2b00'); }
        else if (name === 'M_Sock' || name === 'M_Sole') m.color.set('#F4F7FF');
      } else if (this.skinId === 'tarpan_night') {
        if (name === 'M_Shirt') { m.color.set('#10235A'); if (m.emissive) m.emissive.set('#0d1c45'); }
        else if (name === 'M_Shoe') { m.color.set('#FFD23F'); if (m.emissive) m.emissive.set('#402d00'); }
      } else if (this.skinId === 'vip_gold') {
        if (name === 'M_Shirt' || name === 'M_Shoe') { m.color.set('#FFD23F'); m.metalness = 0.85; m.roughness = 0.18; if (m.emissive) m.emissive.set('#664400'); }
        else if (name === 'M_Shorts') { m.color.set('#0c101d'); m.metalness = 0.45; m.roughness = 0.3; }
        else if (name === 'M_Sock' || name === 'M_Sole') { m.color.set('#FFD23F'); if (m.emissive) m.emissive.set('#442f00'); }
      } else if (this.skinId === 'tarpan_prime') {
        if (name === 'M_Shirt') { m.color.set('#0b1229'); m.metalness = 0.78; m.roughness = 0.18; if (m.emissive) m.emissive.set('#0c526e'); }
        else if (name === 'M_Shorts') { m.color.set('#070a14'); m.metalness = 0.65; m.roughness = 0.24; if (m.emissive) m.emissive.set('#071a26'); }
        else if (name === 'M_Shoe') { m.color.set('#FFD23F'); m.metalness = 0.9; m.roughness = 0.14; if (m.emissive) m.emissive.set('#b86d00'); }
        else if (name === 'M_Sock' || name === 'M_Sole') { m.color.set('#00F5D4'); if (m.emissive) m.emissive.set('#006b5c'); }
      }
      if (this.ironOn) {
        if (name === 'M_Shirt') { m.color.set('#A6121A'); m.metalness = 0.9; m.roughness = 0.16; if (m.emissive) m.emissive.set('#380408'); }
        else if (name === 'M_Shorts') { m.color.set('#D9A520'); m.metalness = 0.92; m.roughness = 0.17; if (m.emissive) m.emissive.set('#3b2800'); }
        else if (name === 'M_Shoe') { m.color.set('#A6121A'); m.metalness = 0.88; m.roughness = 0.18; if (m.emissive) m.emissive.set('#2c0408'); }
        else if (name === 'M_Sock' || name === 'M_Sole') { m.color.set('#00F5D4'); if (m.emissive) m.emissive.set('#007a6b'); }
      }
    }
    const isPrime = this.skinId === 'tarpan_prime';
    if (this.crown) this.crown.visible = isPrime && !this.ironOn;
    if (this.primeAura) this.primeAura.visible = isPrime && !this.ironOn;
    if (this.ironDisc) this.ironDisc.visible = this.ironOn;
    if (this.santaHat) this.santaHat.visible = !isPrime && !this.ironOn;
    if (this.vipHalo) this.vipHalo.visible = this.skinId === 'vip_gold' && !this.ironOn;
    if (this.hoverboard) this.hoverboard.visible = this.boardOn;
    this.applyGearFit();
  }

  applyGearFit() {
    const fit = computeGearFit({ kg: this.currentKg, ironOn: this.ironOn, jetpackOn: this.jetpackOn });
    if (this.ironArmor) {
      this.ironArmor.visible = fit.armor.visible;
      this.ironArmor.position.set(0, fit.armor.y, fit.armor.z);
    }
    if (this.ironHelmet) this.ironHelmet.visible = fit.helmet.visible;
    if (this.ironDisc) this.ironDisc.visible = fit.armor.visible;
    if (this.jetpack) {
      this.jetpack.visible = fit.jetpack.visible;
      this.jetpack.position.set(0, fit.jetpack.y, fit.jetpack.z);
    }
    return fit;
  }

  setSkin(skinId = 'default') { this.skinId = skinId || 'default'; this.applyClothingLook(); }
  setIronGlow(on) { this.ironOn = !!on; this.applyClothingLook(); }

  playJetpackFlight({ fade = 0.12 } = {}) {
    const jump = this.actions.Jump;
    if (!jump) return this.play('Idle', { fade, timeScale: 0.4 });
    jump.enabled = true;
    jump.setEffectiveWeight(1);
    jump.timeScale = 0;
    if (this.current !== jump) {
      jump.play();
      jump.time = JETPACK_FLIGHT_CLIP_T;
      if (this.current) this.current.crossFadeTo(jump, fade, false);
      this.current = jump;
    } else {
      jump.time = JETPACK_FLIGHT_CLIP_T;
    }
  }

  applyFlightPose(state, dt = 0.016) {
    const pose = computeFlightPose({ jetpackOn: this.jetpackOn, ...state });
    if (!this.jetpackOn) return pose;
    const k = Math.min(1, dt * 10);
    this.object.rotation.x = MathUtils.lerp(this.object.rotation.x, pose.pitch, k);
    this.object.rotation.z = MathUtils.lerp(this.object.rotation.z, pose.roll, k);
    this.model.position.y = (this.boardOn ? DECK_TOP_Y : 0) + pose.bobY;
    if (this.current === this.actions.Jump && this.actions.Jump) {
      this.actions.Jump.timeScale = 0;
      this.actions.Jump.time = pose.clipTime;
    }
    return pose;
  }

  setJetpack(on) {
    const next = !!on;
    const changed = this.jetpackOn !== next;
    this.jetpackOn = next;
    this.applyGearFit();
    if (next) {
      if (changed) this.playJetpackFlight({ fade: 0.1 });
    } else {
      this.object.rotation.x = 0;
      this.object.rotation.z = 0;
      this.model.position.y = this.boardOn ? DECK_TOP_Y : 0;
      this.model.rotation.set(0, this.boardOn ? this.boardYawCurrent : BASE_MODEL_YAW, 0);
      if (this.actions.Jump) this.actions.Jump.timeScale = 1;
    }
  }
  playSkateStance({ fade = 0.1, squatTime = SKATE_RIDE_SQUAT_T } = {}) {
    const squat = this.actions.Squat;
    if (!squat) return this.play('Idle', { fade, timeScale: 0.4 });
    squat.enabled = true;
    squat.setEffectiveWeight(1);
    squat.timeScale = 0;
    if (this.current !== squat) {
      squat.play();
      squat.time = squatTime;
      if (this.current) this.current.crossFadeTo(squat, fade, false);
      this.current = squat;
    }
  }

  playSkateTuck({ fade = 0.08 } = {}) {
    return this.playSkateStance({ fade, squatTime: SKATE_TUCK_SQUAT_T });
  }

  applySkatePose(state, dt = 0.016) {
    const pose = computeSkatePose({ boardOn: this.boardOn, ...state });
    if (!this.boardOn) {
      this.model.position.y = 0;
      this.model.rotation.set(0, BASE_MODEL_YAW, 0);
      this.boardYawCurrent = BASE_MODEL_YAW;
      if (this.hoverboard) {
        this.hoverboard.position.set(0, 0, 0);
        this.hoverboard.rotation.set(0, 0, 0);
      }
      return pose;
    }
    const k = Math.min(1, dt * 14);
    this.boardYawCurrent = MathUtils.lerp(this.boardYawCurrent, pose.modelYaw, k);
    this.model.position.y = MathUtils.lerp(this.model.position.y, pose.modelY, k);
    this.model.rotation.y = this.boardYawCurrent;
    this.model.rotation.x = MathUtils.lerp(this.model.rotation.x, pose.modelPitch, k);
    this.model.rotation.z = MathUtils.lerp(this.model.rotation.z, pose.modelRoll, k);
    if (this.current === this.actions.Squat && this.actions.Squat) {
      this.actions.Squat.timeScale = 0;
      this.actions.Squat.time = MathUtils.lerp(this.actions.Squat.time, pose.squatTime, Math.min(1, dt * 16));
    }
    if (this.hoverboard) {
      this.hoverboard.position.y = pose.boardY;
      this.hoverboard.rotation.x = MathUtils.lerp(this.hoverboard.rotation.x, pose.boardPitch, k);
      this.hoverboard.rotation.z = MathUtils.lerp(this.hoverboard.rotation.z, pose.boardRoll, k);
    }
    return pose;
  }

  setHoverboard(on) {
    const next = !!on;
    const changed = this.boardOn !== next;
    this.boardOn = next;
    if (this.hoverboard) this.hoverboard.visible = next;
    if (next) {
      if (changed) {
        const pose = computeSkatePose({ boardOn: true, grounded: true });
        this.boardYawCurrent = pose.modelYaw;
        this.model.position.y = pose.modelY;
        this.model.rotation.set(pose.modelPitch, pose.modelYaw, pose.modelRoll);
        if (this.hoverboard) {
          this.hoverboard.position.set(0, pose.boardY, 0);
          this.hoverboard.rotation.set(pose.boardPitch, 0, pose.boardRoll);
        }
        this.playSkateStance({ fade: 0.08 });
      }
    } else {
      // Full clean reset back to neutral running pose
      this.model.position.y = 0;
      this.model.rotation.set(0, BASE_MODEL_YAW, 0);
      this.boardYawCurrent = BASE_MODEL_YAW;
      if (this.hoverboard) {
        this.hoverboard.position.set(0, 0, 0);
        this.hoverboard.rotation.set(0, 0, 0);
      }
      if (this.actions.Squat) this.actions.Squat.timeScale = 1;
    }
  }

  /** Вес 90…190 кг → морф heavy на все 10 примитивов + подгонка ранца и брони под спину. */
  setWeight(kg) {
    this.currentKg = kg;
    const h = MathUtils.clamp((kg - 90) / 100, 0, 1);
    for (const m of this.meshes) m.morphTargetInfluences[m.morphTargetDictionary.heavy] = h;
    if (this.gearRoot) this.applyGearFit();
  }

  play(name, { fade = 0.12, timeScale = 1, restart = true } = {}) {
    const next = this.actions[name];
    if (!next) return;
    next.timeScale = timeScale;
    if (this.current === next && !restart) return;
    if (restart || this.current !== next) next.reset();
    next.enabled = true; next.setEffectiveWeight(1);
    next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, fade, false);
    this.current = next;
  }

  update(dt) {
    this.mixer.update(dt);
    this.auraT = (this.auraT || 0) + dt;
    if (this.primeAura?.visible) {
      const { r1, r2, baseRing, disc } = this.primeAura.userData;
      r1.rotation.z += dt * 1.65;
      r1.rotation.x = Math.PI * 0.40 + Math.sin(this.auraT * 1.4) * 0.06;
      r2.rotation.z -= dt * 1.25;
      r2.rotation.x = -Math.PI * 0.36 + Math.cos(this.auraT * 1.1) * 0.06;
      const sc = 1 + 0.055 * Math.sin(this.auraT * 3.8);
      if (baseRing) baseRing.scale.setScalar(1 + 0.04 * Math.sin(this.auraT * 3.2));
      disc.scale.setScalar(sc);
      disc.material.opacity = 0.24 + 0.06 * Math.sin(this.auraT * 3.8);
    }
    if (this.vipHalo?.visible) {
      const { outer, inner, disc } = this.vipHalo.userData;
      if (outer) outer.scale.setScalar(1 + 0.035 * Math.sin(this.auraT * 2.8));
      if (inner) {
        inner.rotation.z += dt * 1.1;
        inner.rotation.x = Math.PI * 0.44 + Math.sin(this.auraT * 1.5) * 0.05;
      }
      if (disc) {
        disc.scale.setScalar(1 + 0.05 * Math.sin(this.auraT * 2.8));
        disc.material.opacity = 0.22 + 0.05 * Math.sin(this.auraT * 2.8);
      }
    }
    if (this.ironArmor?.visible) {
      const { jetL, jetR, disc } = this.ironArmor.userData;
      const pulse = 0.85 + Math.sin(this.auraT * 28) * 0.28;
      if (jetL && jetR) { jetL.scale.set(1, pulse, 1); jetR.scale.set(1, pulse, 1); }
      if (disc) disc.scale.setScalar(1 + 0.07 * Math.sin(this.auraT * 8));
      if (this.armorNeonMats.length > 0) {
        const em = 1.5 + Math.sin(this.auraT * 9) * 0.35;
        for (let i = 0; i < this.armorNeonMats.length; i++) {
          if (this.armorNeonMats[i].emissive) this.armorNeonMats[i].emissiveIntensity = em;
        }
      }
    }
    if (this.jetpack?.visible) {
      const { fL, fR, iL, iR } = this.jetpack.userData;
      const fl = 0.88 + Math.sin(this.auraT * 36) * 0.24;
      if (fL && fR) { fL.scale.set(1, fl, 1); fR.scale.set(1, fl, 1); }
      if (iL && iR) { iL.scale.set(1, fl * 0.95, 1); iR.scale.set(1, fl * 0.95, 1); }
      if (this.jetpackNeonMats.length > 0) {
        const em = 1.55 + Math.sin(this.auraT * 12) * 0.35;
        for (let i = 0; i < this.jetpackNeonMats.length; i++) {
          if (this.jetpackNeonMats[i].emissive) this.jetpackNeonMats[i].emissiveIntensity = em;
        }
      }
    }
    if (this.hoverboard?.visible && this.boardNeonMats.length > 0) {
      const p = 1.45 + Math.sin(this.auraT * 10) * 0.35;
      for (let i = 0; i < this.boardNeonMats.length; i++) {
        if (this.boardNeonMats[i].emissive) this.boardNeonMats[i].emissiveIntensity = p;
      }
    }
  }
}

function makeCoach(gltf) {
  const root = gltf.scene;
  const recolor = { M_Shirt: '#E2412F', M_Shorts: '#1B2A57', M_Hair: '#3A2A1E', M_Brow: '#2A1E16', M_Sock: '#EEF1FA', M_Shoe: '#EEF1FA', M_Sole: '#1B2A57' };
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    const c = recolor[o.material.name];
    if (c) o.material.color = new Color(c);
    if (o.material.name === 'M_Print') o.visible = false; // футболка «Залізний хлопець» — только у Кирилла
  });
  const coach = new Actor(root, gltf.animations, { hat: false });
  coach.setWeight(90);
  coach.model.scale.setScalar(0.97);
  // кепка (або різдвяна шапка взимку) і свисток на костях із public/models/hero_props.glb
  let head = null, neck = null;
  root.traverse((o) => { if (o.isBone && o.name === 'Head') head = o; if (o.isBone && o.name === 'neck_01') neck = o; });
  if (head) {
    coach.cap = new Group();
    coach.headBone = head;
    coach.object.add(coach.cap);
  }
  if (neck) {
    coach.whistle = new Group();
    coach.neckBone = neck;
    coach.object.add(coach.whistle);
  }
  loadHeroProps().then((tpl) => {
    if (coach.cap) {
      const nodeName = WINTER ? 'SantaHat' : 'CoachCap';
      const node = tpl.getObjectByName(nodeName);
      if (node) {
        const { root: capRoot } = prepareGearModel(node.clone(true), [], ['M_PropGold']);
        if (WINTER) capRoot.scale.setScalar(0.90);
        coach.cap.add(capRoot);
      }
    }
    if (coach.whistle) {
      const node = tpl.getObjectByName('CoachWhistle');
      if (node) {
        const { root: wRoot } = prepareGearModel(node.clone(true), [], ['M_PropGold']);
        coach.whistle.add(wRoot);
      }
    }
  }).catch((e) => console.warn('coach hero_props load failed', e));
  // оси костей UE-скелета повёрнуты как попало — реквизит ставим по мировой позиции кости каждый кадр
  const v = new Vector3();
  coach.updateProps = () => {
    if (coach.cap) {
      coach.headBone.getWorldPosition(v); coach.object.worldToLocal(v);
      coach.cap.position.set(v.x, v.y + (WINTER ? 0.195 : 0.192), v.z + 0.004);
      coach.cap.rotation.set(-0.06, Math.PI, 0);
    }
    if (coach.whistle) {
      coach.neckBone.getWorldPosition(v); coach.object.worldToLocal(v);
      coach.whistle.position.set(v.x + 0.03, v.y - 0.12, v.z - 0.16);
      coach.whistle.rotation.set(0, Math.PI, 0);
    }
  };
  return coach;
}
