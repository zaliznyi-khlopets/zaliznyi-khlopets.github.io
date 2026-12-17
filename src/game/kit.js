// Загрузка наборов моделей (park.glb — поезда и реквизит, items.glb — бонусы) и сборка мешей/инстансов.
// Модели: у каждой два материала — M_Paint (краска в вершинных цветах) и M_Glow (фары, окна, огни, без света).
// Документация: docs/TRAINS.md.
import { Group, Mesh, InstancedMesh, MeshStandardMaterial, MeshBasicMaterial, Matrix4, Quaternion, Vector3, Euler, Box3, Color } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
MeshoptDecoder.useWorkers(2); // розпаковка геометрії у воркерах, не в головному потоці (і для kirill.glb — модуль спільний)

/** Ночная «подсветка краски»: доля собственного цвета, которая видна без света (0 днём, ~0,2 ночью). Общая на все наборы. */
export const PAINT_LIFT = { value: 0.2 };
/** Контровой отблеск по краю форм (френель): цвет неба у горизонта, задаёт палитра мира. Общий на все наборы. */
export const RIM = { color: new Color(0x6f8be0).multiplyScalar(0.35) };
const RIM_U = { value: RIM.color };

export function kitMaterials() {
  const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.44, metalness: 0.10 });
  // контактне AO біля землі + легке зерно матеріалу + нічна підсвітка + контровий відблиск (0 зайвих проходів)
  paint.onBeforeCompile = (s) => {
    s.uniforms.uLift = PAINT_LIFT; s.uniforms.uRim = RIM_U;
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'varying vec3 vWPos;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
	vec4 _wp = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		_wp = instanceMatrix * _wp;
	#endif
	vWPos = ( modelMatrix * _wp ).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'varying vec3 vWPos;\nuniform float uLift;\nuniform vec3 uRim;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	float gAo = mix( 0.72, 1.0, smoothstep( 0.0, 0.9, max( 0.0, vWPos.y ) ) );
	float grain = 1.0 + 0.03 * sin( vWPos.x * 19.0 + vWPos.z * 17.0 ) * cos( vWPos.y * 23.0 );
	diffuseColor.rgb *= gAo * grain;
	totalEmissiveRadiance += diffuseColor.rgb * uLift;
	float rimF = 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
	totalEmissiveRadiance += uRim * ( rimF * rimF * rimF ) * ( 0.6 + 0.4 * diffuseColor.rgb );`);
  };
  paint.customProgramCacheKey = () => 'kit-paint-ao';
  return { paint, glow: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }) };
}

/** Материалы символов городов: туман для них вдвое дальше и не глушит силуэт целиком — Держпром виден за 400 м, как в дымке. */
export function distantMaterials() {
  const m = kitMaterials();
  for (const mat of [m.paint, m.glow]) {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (s, r) => {
      prev.call(mat, s, r);
      s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
	gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 0.72 * smoothstep(fogNear * 2.0, fogFar * 1.8, vFogDepth));
#endif`);
    };
    mat.customProgramCacheKey = () => 'distant';
  }
  return m;
}

/** → { models: { [name]: { parts: [{ geometry, glow }], extras, box } }, mesh(name), instanced(name, n) } */
export async function loadKit(url, { onProgress, materials = kitMaterials() } = {}) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url, onProgress);
  const models = {};
  // геометрия квантована (KHR_mesh_quantization): масштаб/сдвиг деквантизации живут в матрице узла — несём её с собой.
  // Матрицы считаем один раз до цикла (в цикле это был пересчёт всей сцены на каждый узел парка).
  gltf.scene.updateMatrixWorld(true);
  for (const node of gltf.scene.children) {
    const meshes = node.isMesh ? [node] : node.children.filter((c) => c.isMesh);
    const parts = meshes.map((m) => ({ geometry: m.geometry, glow: m.material.name === 'M_Glow', matrix: m.matrixWorld.clone() }));
    const box = new Box3();
    // рамку GLTFLoader уже взял из min/max аксессора — пересчёт по всем вершинам стоил ~0,8 с на загрузке
    parts.forEach((p) => { if (!p.geometry.boundingBox) p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix)); });
    models[node.name] = { parts, extras: { ...node.userData }, box };
  }
  return {
    models,
    materials,
    /** Обычная группа мешей (для витрины, главной, катсцен). */
    mesh(name) {
      const g = new Group(); g.name = name;
      for (const p of need(models, name).parts) {
        const m = new Mesh(p.geometry, p.glow ? materials.glow : materials.paint);
        m.castShadow = !p.glow; m.receiveShadow = !p.glow;
        m.applyMatrix4(p.matrix);
        g.add(m);
      }
      g.userData = { ...models[name].extras };
      return g;
    },
    /** Пул инстансов: один draw call на материал, сколько бы копий ни стояло. */
    instanced(name, count) { return new InstancedModel(need(models, name), materials, count); },
  };
}

const need = (models, name) => { if (!models[name]) throw new Error(`нет модели ${name}`); return models[name]; };

const _m = new Matrix4(), _m2 = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(), _e = new Euler();

export class InstancedModel {
  constructor(model, materials, count) {
    this.model = model;
    this.object = new Group();
    this.meshes = model.parts.map((p) => {
      const im = new InstancedMesh(p.geometry, p.glow ? materials.glow : materials.paint, count);
      im.castShadow = !p.glow; im.receiveShadow = !p.glow;
      im.frustumCulled = false; // инстансы разбросаны по трассе: сфера пересчитывалась бы каждый кадр
      im.count = 0; im.visible = false; // пустой пул не рисуется: в парке ~20 серий × 2 материала, занята малая часть
      this.object.add(im);
      return im;
    });
    this.capacity = count;
    this.free = Array.from({ length: count }, (_, i) => count - 1 - i);
    this.used = 0;
    this.max = 0; // старший занятый индекс + 1
    _m.makeScale(0, 0, 0);
    for (const im of this.meshes) for (let i = 0; i < count; i++) im.setMatrixAt(i, _m);
  }

  /** Взять слот; null, если пул кончился. */
  take() {
    const i = this.free.pop();
    if (i === undefined) return null;
    this.used++;
    if (i + 1 > this.max) { this.max = i + 1; for (const im of this.meshes) { im.count = this.max; im.visible = true; } }
    return i;
  }

  release(i) {
    if (i == null) return;
    _m.makeScale(0, 0, 0);
    for (const im of this.meshes) { im.setMatrixAt(i, _m); im.instanceMatrix.needsUpdate = true; }
    this.free.push(i); this.used--;
    if (!this.used) { this.max = 0; for (const im of this.meshes) { im.count = 0; im.visible = false; } }
  }

  set(i, x, y, z, rotY = 0, scale = 1, rotX = 0, rotZ = 0) {
    _p.set(x, y, z); _q.setFromEuler(_e.set(rotX, rotY, rotZ)); _s.setScalar(scale);
    _m.compose(_p, _q, _s);
    this.meshes.forEach((im, k) => { im.setMatrixAt(i, _m2.multiplyMatrices(_m, this.model.parts[k].matrix)); im.instanceMatrix.needsUpdate = true; });
  }

  releaseAll() { for (let i = 0; i < this.capacity; i++) if (!this.free.includes(i)) this.release(i); }
}
