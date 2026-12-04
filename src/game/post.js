// FXAA поверх готового кадру: копія буфера екрана → один повноекранний прохід. На Intel HD у рази дешевше за MSAA
// і без float-цілей (тонмапінг і sRGB уже в кадрі, шейдер лише згладжує краї).
import { FramebufferTexture, Vector2, Mesh, PlaneGeometry, ShaderMaterial, OrthographicCamera, Scene, LinearFilter } from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

export class Fxaa {
  constructor(renderer) {
    this.r = renderer; this.size = new Vector2(); this.tex = null;
    this.mat = new ShaderMaterial({
      vertexShader: FXAAShader.vertexShader, fragmentShader: FXAAShader.fragmentShader,
      uniforms: { tDiffuse: { value: null }, resolution: { value: new Vector2() } },
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.scene = new Scene(); this.cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const q = new Mesh(new PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q);
  }

  render(scene, camera) {
    const r = this.r;
    r.render(scene, camera);
    r.getDrawingBufferSize(this.size);
    if (!this.tex || this.tex.image.width !== this.size.x || this.tex.image.height !== this.size.y) {
      this.tex?.dispose();
      this.tex = new FramebufferTexture(this.size.x, this.size.y);
      this.tex.minFilter = this.tex.magFilter = LinearFilter; // FXAA бере вибірки між пікселями
      this.mat.uniforms.tDiffuse.value = this.tex;
      this.mat.uniforms.resolution.value.set(1 / this.size.x, 1 / this.size.y);
    }
    r.copyFramebufferToTexture(this.tex);
    const ac = r.autoClear, ar = r.info.autoReset; r.autoClear = false; r.info.autoReset = false; // лічильники кадру — сцена + прохід
    r.render(this.scene, this.cam);
    r.autoClear = ac; r.info.autoReset = ar;
  }
}
