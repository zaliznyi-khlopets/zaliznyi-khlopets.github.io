// Худое лицо Кирилла: по мере похудения текстура лица плавно переходит в фото после проекта
// (kirill-thin.webp рядом с kirill.glb, альфа — маска лица). Вес смешивания шейдер берёт прямо из морфа heavy,
// поэтому код, который двигает морф (игра, главная, просмотрщик), о лице ничего не знает. Без импортов three:
// текстуру создаёт вызывающий код своим TextureLoader (просмотрщик грузит three с CDN).
export function addThinFace(root, tex) {
  tex.flipY = false; // glTF-развёртка
  tex.colorSpace = 'srgb';
  root.traverse((o) => {
    const i = o.morphTargetDictionary?.heavy;
    if (i === undefined || !o.material?.map) return;
    o.material.onBeforeCompile = (sh) => {
      sh.uniforms.thinMap = { value: tex };
      sh.vertexShader = 'varying float vThin;\n' + sh.vertexShader.replace(
        '#include <morphtarget_vertex>', `#include <morphtarget_vertex>\n\tvThin = 1.0 - morphTargetInfluences[ ${i} ];`);
      sh.fragmentShader = 'uniform sampler2D thinMap;\nvarying float vThin;\n' + sh.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n\t{ vec4 t = texture2D( thinMap, vMapUv ); diffuseColor.rgb = mix( diffuseColor.rgb, t.rgb, t.a * vThin ); }');
    };
    o.material.needsUpdate = true;
  });
}
