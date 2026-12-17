// FXAA + селективний Bloom + швидкісна хроматична аберація поверх готового кадру в одному проході (0 зайвих render target).
import { FramebufferTexture, Vector2, Mesh, PlaneGeometry, ShaderMaterial, OrthographicCamera, Scene, LinearFilter, Color } from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/** Корекція кадру + селективний Bloom + хроматична аберація (задаються світом і подіями раннера). */
export const GRADE = {
  sat: { value: 1.12 },
  con: { value: 0.22 },
  vig: { value: 0.26 },
  lift: { value: new Color(0x0a1024) },
  bloom: { value: 0.44 },
  ab: { value: 0.0 },
};

const BLOOM_FN = `
vec3 sampleBloom( sampler2D tex, vec2 uv, vec2 px ) {
  vec3 acc = vec3( 0.0 );
  vec2 r1 = px * 3.5;
  vec2 r2 = px * 8.0;
  vec2 r3 = px * 14.5;
  vec3 s0 = texture2D( tex, clamp( uv + vec2( r1.x, 0.0 ), 0.001, 0.999 ) ).rgb;
  vec3 s1 = texture2D( tex, clamp( uv - vec2( r1.x, 0.0 ), 0.001, 0.999 ) ).rgb;
  vec3 s2 = texture2D( tex, clamp( uv + vec2( 0.0, r1.y ), 0.001, 0.999 ) ).rgb;
  vec3 s3 = texture2D( tex, clamp( uv - vec2( 0.0, r1.y ), 0.001, 0.999 ) ).rgb;
  vec3 s4 = texture2D( tex, clamp( uv + r2, 0.001, 0.999 ) ).rgb;
  vec3 s5 = texture2D( tex, clamp( uv - r2, 0.001, 0.999 ) ).rgb;
  vec3 s6 = texture2D( tex, clamp( uv + vec2( -r2.x, r2.y ), 0.001, 0.999 ) ).rgb;
  vec3 s7 = texture2D( tex, clamp( uv + vec2( r2.x, -r2.y ), 0.001, 0.999 ) ).rgb;
  vec3 s8 = texture2D( tex, clamp( uv + vec2( r3.x, 0.0 ), 0.001, 0.999 ) ).rgb;
  vec3 s9 = texture2D( tex, clamp( uv - vec2( r3.x, 0.0 ), 0.001, 0.999 ) ).rgb;
  vec3 s10 = texture2D( tex, clamp( uv + vec2( 0.0, r3.y ), 0.001, 0.999 ) ).rgb;
  vec3 s11 = texture2D( tex, clamp( uv - vec2( 0.0, r3.y ), 0.001, 0.999 ) ).rgb;
  acc += max( vec3( 0.0 ), s0 - 0.72 ) + max( vec3( 0.0 ), s1 - 0.72 ) + max( vec3( 0.0 ), s2 - 0.72 ) + max( vec3( 0.0 ), s3 - 0.72 );
  acc += max( vec3( 0.0 ), s4 - 0.72 ) + max( vec3( 0.0 ), s5 - 0.72 ) + max( vec3( 0.0 ), s6 - 0.72 ) + max( vec3( 0.0 ), s7 - 0.72 );
  acc += ( max( vec3( 0.0 ), s8 - 0.76 ) + max( vec3( 0.0 ), s9 - 0.76 ) + max( vec3( 0.0 ), s10 - 0.76 ) + max( vec3( 0.0 ), s11 - 0.76 ) ) * 0.65;
  return acc * 0.095;
}
`;

const fragmentShader = FXAAShader.fragmentShader
  .replace('uniform vec2 resolution;', `uniform vec2 resolution;\nuniform float uSat, uCon, uVig, uBloom, uAb;\nuniform vec3 uLift;\n${BLOOM_FN}`)
  .replace('gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );', `vec4 fx = ApplyFXAA( tDiffuse, resolution.xy, vUv );
			vec3 c = fx.rgb;
			if ( uAb > 0.002 ) {
				vec2 abOff = ( vUv - 0.5 ) * ( uAb * 0.009 );
				c.r = mix( c.r, texture2D( tDiffuse, clamp( vUv + abOff, 0.001, 0.999 ) ).r, 0.78 );
				c.b = mix( c.b, texture2D( tDiffuse, clamp( vUv - abOff, 0.001, 0.999 ) ).b, 0.78 );
			}
			if ( uBloom > 0.002 ) {
				c += sampleBloom( tDiffuse, vUv, resolution.xy ) * uBloom;
			}
			float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
			c = mix( vec3( l ), c, uSat );
			c = mix( c, c * c * ( 3.0 - 2.0 * c ), uCon );
			c += uLift * pow( clamp( 1.0 - l, 0.0, 1.0 ), 3.0 );
			vec2 q = vUv - 0.5; q.x *= resolution.y / resolution.x;
			c *= 1.0 - uVig * smoothstep( 0.18, 0.62, dot( q, q ) * 2.2 );
			gl_FragColor = vec4( c, fx.a );`);

export class Fxaa {
  constructor(renderer) {
    this.r = renderer; this.size = new Vector2(); this.tex = null;
    this.mat = new ShaderMaterial({
      vertexShader: FXAAShader.vertexShader, fragmentShader,
      uniforms: {
        tDiffuse: { value: null }, resolution: { value: new Vector2() },
        uSat: GRADE.sat, uCon: GRADE.con, uVig: GRADE.vig, uLift: GRADE.lift, uBloom: GRADE.bloom, uAb: GRADE.ab,
      },
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    if (!fragmentShader.includes('uBloom')) console.warn('post: FXAA-шейдер three змінився, ефекти не вставлено');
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
    const ac = r.autoClear, ar = r.info.autoReset; r.autoClear = false; r.info.autoReset = false;
    r.render(this.scene, this.cam);
    r.autoClear = ac; r.info.autoReset = ar;
  }
}
