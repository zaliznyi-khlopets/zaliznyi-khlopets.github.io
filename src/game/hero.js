// Кирилл (kirill.glb — по скану, S3b) и вымышленный тренер (coach.glb — прежняя мультяшная модель S3 с обычным лицом):
// худой (heavy = 0), красный костюм, кепка, свисток. Скелет и клипы у обоих одинаковые.
import {
  AnimationMixer, LoopOnce, Mesh, Group, CylinderGeometry, SphereGeometry, BoxGeometry, MeshStandardMaterial, PlaneGeometry,
  MeshBasicMaterial, MathUtils, Color, Vector3, TextureLoader,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLOW } from './world.js';
import { addThinFace } from '../scene/thinFace.js';

const ONCE = ['Jump', 'Slide', 'StrafeL', 'StrafeR', 'Fall', 'GetUp', 'Caught', 'Eat'];

export async function loadHeroes(url, onProgress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [gltf, coach] = await Promise.all([loader.loadAsync(url, onProgress), loader.loadAsync(url.replace('kirill', 'coach'))]);
  // худое лицо догружается следом: не успело или не загрузилось — остаётся основная текстура
  new TextureLoader().loadAsync(url.replace(/\.glb$/, '-thin.webp')).then((t) => addThinFace(gltf.scene, t)).catch(() => {});
  return { kirill: new Actor(gltf.scene, gltf.animations), coach: makeCoach(coach) };
}

class Actor {
  constructor(root, clips) {
    this.object = new Group();
    this.model = root;
    this.model.rotation.y = Math.PI; // модель смотрит в +Z, бежим в −Z
    this.object.add(this.model);
    this.meshes = [];
    root.traverse((o) => {
      if (o.isMesh) { o.frustumCulled = false; if (o.morphTargetDictionary?.heavy !== undefined) this.meshes.push(o); }
    });
    this.mixer = new AnimationMixer(root);
    this.actions = Object.fromEntries(clips.map((c) => [c.name, this.mixer.clipAction(c)]));
    for (const n of ONCE) if (this.actions[n]) { this.actions[n].setLoop(LoopOnce); this.actions[n].clampWhenFinished = true; }
    this.current = null;
    // тень-подложка (теней в сцене нет — бюджет HD 520)
    const shadow = new Mesh(new PlaneGeometry(1.6, 1.6), new MeshBasicMaterial({ map: GLOW, color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 1;
    this.shadow = shadow;
  }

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
  const coach = new Actor(root, gltf.animations);
  coach.setWeight(90);
  coach.model.scale.setScalar(0.97);
  // кепка и свисток на костях
  let head = null, neck = null;
  root.traverse((o) => { if (o.isBone && o.name === 'Head') head = o; if (o.isBone && o.name === 'neck_01') neck = o; });
  const red = new MeshStandardMaterial({ color: '#E2412F', roughness: 0.6 });
  const white = new MeshStandardMaterial({ color: '#EEF1FA', roughness: 0.5 });
  if (head) {
    const cap = new Group();
    const dome = new Mesh(new SphereGeometry(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), red); dome.scale.set(1.05, 0.75, 1.15);
    const visor = new Mesh(new CylinderGeometry(0.17, 0.17, 0.02, 14, 1, false, -Math.PI / 2, Math.PI), white); visor.position.set(0, 0.0, 0.07); visor.scale.set(1, 1, 1.25);
    const band = new Mesh(new CylinderGeometry(0.178, 0.178, 0.04, 14, 1, true), white); band.position.y = 0.01;
    cap.add(dome, visor, band);
    coach.cap = cap; coach.headBone = head;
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
      coach.cap.position.set(v.x, v.y + 0.13, v.z - 0.01); coach.cap.rotation.set(-0.12, Math.PI, 0);
    }
    if (coach.whistle) {
      coach.neckBone.getWorldPosition(v); coach.object.worldToLocal(v);
      coach.whistle.position.set(v.x + 0.04, v.y - 0.12, v.z - 0.16);
    }
  };
  return coach;
}
