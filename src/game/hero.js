// Кирилл (kirill.glb — по скану, S3b) и вымышленный тренер (coach.glb — прежняя мультяшная модель S3 с обычным лицом):
// худой (heavy = 0), красный костюм, кепка, свисток. Скелет и клипы у обоих одинаковые.
import {
  AnimationMixer, LoopOnce, Mesh, Group, CylinderGeometry, SphereGeometry, BoxGeometry, ConeGeometry, TorusGeometry,
  MeshStandardMaterial, PlaneGeometry, MeshBasicMaterial, MathUtils, Color, Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLOW } from './world.js';
import { PAINT_LIFT, RIM } from './kit.js';
import { WINTER } from '../season.js';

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

function makeSantaHat(colorHex = 0xd92626) {
  const hat = new Group();
  const fur = new MeshStandardMaterial({ color: '#F4F7FF', roughness: 0.72 });
  const fabric = new MeshStandardMaterial({ color: colorHex, roughness: 0.56 });
  const rim = new Mesh(new TorusGeometry(0.165, 0.042, 8, 18), fur);
  rim.rotation.x = Math.PI / 2;
  const cone = new Mesh(new ConeGeometry(0.16, 0.36, 14), fabric);
  cone.position.set(0, 0.17, -0.02);
  cone.rotation.set(-0.24, 0, -0.18);
  const pom = new Mesh(new SphereGeometry(0.055, 10, 8), fur);
  pom.position.set(-0.06, 0.34, -0.10);
  hat.add(rim, cone, pom);
  return hat;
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
    if (WINTER && hat && this.headBone) {
      this.santaHat = makeSantaHat(0xd92626);
      this.object.add(this.santaHat);
      const hv = new Vector3();
      this.updateProps = () => {
        this.headBone.getWorldPosition(hv); this.object.worldToLocal(hv);
        this.santaHat.position.set(hv.x, hv.y + 0.185, hv.z - 0.01);
        this.santaHat.rotation.set(-0.08, Math.PI, 0);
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
      }
      if (this.ironOn && m.emissive) {
        if (name === 'M_Shirt' || name === 'M_Shoe' || name === 'M_Shorts') m.emissive.set('#7a5400');
      }
    }
  }

  setSkin(skinId = 'default') { this.skinId = skinId || 'default'; this.applyClothingLook(); }
  setIronGlow(on) { this.ironOn = !!on; this.applyClothingLook(); }

  /** Вес 90…190 кг → морф heavy на все 10 примитивов. */
  setWeight(kg) {
    const h = MathUtils.clamp((kg - 90) / 100, 0, 1);
    for (const m of this.meshes) m.morphTargetInfluences[m.morphTargetDictionary.heavy] = h;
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

  update(dt) { this.mixer.update(dt); }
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
  // кепка (або різдвяна шапка взимку) і свисток на костях
  let head = null, neck = null;
  root.traverse((o) => { if (o.isBone && o.name === 'Head') head = o; if (o.isBone && o.name === 'neck_01') neck = o; });
  const red = new MeshStandardMaterial({ color: '#E2412F', roughness: 0.58 });
  const navy = new MeshStandardMaterial({ color: '#1B2A57', roughness: 0.6 });
  const accent = new MeshStandardMaterial({ color: '#FFD23F', roughness: 0.5 });
  if (head) {
    if (WINTER) {
      coach.cap = makeSantaHat(0xd92626);
    } else {
      const cap = new Group();
      const dome = new Mesh(new SphereGeometry(0.175, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), red);
      dome.scale.set(1.04, 0.82, 1.15);
      const visor = new Mesh(new CylinderGeometry(0.172, 0.178, 0.018, 16, 1, false, -Math.PI / 2, Math.PI), navy);
      visor.position.set(0, 0.0, 0.09); visor.scale.set(1.0, 1, 1.32); visor.rotation.x = 0.08;
      const band = new Mesh(new CylinderGeometry(0.178, 0.178, 0.022, 16, 1, true), navy);
      band.position.y = 0.006; band.scale.set(1.04, 1, 1.15);
      const btn = new Mesh(new SphereGeometry(0.02, 8, 6), accent);
      btn.position.set(0, 0.145, 0);
      cap.add(dome, visor, band, btn);
      coach.cap = cap;
    }
    coach.headBone = head;
  }
  if (neck) {
    const whistle = new Mesh(new BoxGeometry(0.06, 0.035, 0.035), new MeshStandardMaterial({ color: '#C9CED6', metalness: 0.8, roughness: 0.25 }));
    coach.whistle = whistle; coach.neckBone = neck;
  }
  // оси костей UE-скелета повёрнуты как попало — реквизит ставим по мировой позиции кости каждый кадр
  const v = new Vector3();
  if (coach.cap) coach.object.add(coach.cap);
  if (coach.whistle) coach.object.add(coach.whistle);
  coach.updateProps = () => {
    if (coach.cap) {
      coach.headBone.getWorldPosition(v); coach.object.worldToLocal(v);
      coach.cap.position.set(v.x, v.y + 0.175, v.z - 0.005); coach.cap.rotation.set(-0.08, Math.PI, 0);
    }
    if (coach.whistle) {
      coach.neckBone.getWorldPosition(v); coach.object.worldToLocal(v);
      coach.whistle.position.set(v.x + 0.04, v.y - 0.12, v.z - 0.16);
    }
  };
  return coach;
}
