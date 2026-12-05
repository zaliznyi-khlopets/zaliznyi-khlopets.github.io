// Кирилл на перроне: GLB догружается после старта сцены (не влияет на первый экран), дышит клипом Idle,
// полнота — морф heavy по последнему весу с табло (docs/CHARACTER.md).
import { AnimationMixer, MathUtils, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { addThinFace } from './thinFace.js';

export async function loadKirill(url, kg = 190) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  const root = gltf.scene;
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false; // bounding box SkinnedMesh считается по bind-позе
    if (o.morphTargetDictionary?.heavy !== undefined) meshes.push(o);
  });
  const mixer = new AnimationMixer(root);
  const idle = gltf.animations.find((c) => c.name === 'Idle');
  if (idle) mixer.clipAction(idle).play();
  mixer.update(0); // поза из клипа сразу, даже если цикл стоит (reduced motion)
  root.userData.mixer = mixer;
  root.userData.setWeight = (v) => {
    const h = MathUtils.clamp((v - 90) / 100, 0, 1);
    for (const m of meshes) m.morphTargetInfluences[m.morphTargetDictionary.heavy] = h;
  };
  root.userData.setWeight(kg);
  new TextureLoader().loadAsync(url.replace(/\.glb$/, '-thin.webp')).then((t) => addThinFace(root, t)).catch(() => {});
  return root;
}
