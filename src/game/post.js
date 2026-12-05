// FXAA поверх готового кадру: копія буфера екрана → один повноекранний прохід. На Intel HD у рази дешевше за MSAA
// і без float-цілей (тонмапінг і sRGB уже в кадрі, шейдер лише згладжує краї).
// У тому ж проході — колірна корекція «нічної станції»: насиченість, м'який S-контраст, тінь у колір міста, віньєтка.
// Параметри задає світ (GRADE, world.js — за палітрою міста); окремого проходу немає, ціна — кілька ALU на піксель.
import { FramebufferTexture, Vector2, Mesh, PlaneGeometry, ShaderMaterial, OrthographicCamera, Scene, LinearFilter, Color } from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/** Корекція кадру: sat — насиченість, con — S-контраст (0..1), vig — віньєтка, lift — колір тіней (додається в темне). */
export const GRADE = { sat: { value: 1.1 }, con: { value: 0.22 }, vig: { value: 0.26 }, lift: { value: new Color(0x0a1024) } };

const fragmentShader = FXAAShader.fragmentShader
  .replace('uniform vec2 resolution;', 'uniform vec2 resolution;\nuniform float uSat, uCon, uVig;\nuniform vec3 uLift;')
  .replace('gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );', `vec4 fx = ApplyFXAA( tDiffuse, resolution.xy, vUv );
			vec3 c = fx.rgb;
			float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
			c = mix( vec3( l ), c, uSat );
			c = mix( c, c * c * ( 3.0 - 2.0 * c ), uCon );
			c += uLift * pow( 1.0 - l, 3.0 );
			vec2 q = vUv - 0.5; q.x *= resolution.y / resolution.x;
			c *= 1.0 - uVig * smoothstep( 0.18, 0.62, dot( q, q ) * 2.2 );
			gl_FragColor = vec4( c, fx.a );`);

export class Fxaa {
  constructor(renderer) {
    this.r = renderer; this.size = new Vector2(); this.tex = null;
    this.mat = new ShaderMaterial({
      vertexShader: FXAAShader.vertexShader, fragmentShader,
      uniforms: { tDiffuse: { value: null }, resolution: { value: new Vector2() }, uSat: GRADE.sat, uCon: GRADE.con, uVig: GRADE.vig, uLift: GRADE.lift },
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    if (!fragmentShader.includes('uSat )')) console.warn('post: FXAA-шейдер three змінився, корекцію не вставлено');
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
