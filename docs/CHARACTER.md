# Кирилл — 3D-персонаж (`public/models/kirill.glb`)

Мультяшный low-poly Кирилл: рост 190 см, светлые волосы, жёлтая футболка «ЗАЛІЗНИЙ ХЛОПЕЦЬ» (на спине — знак-рейки),
чёрные шорты, белые носки, тёмно-синие кроссовки. Один файл, **865 КБ** (бюджет 2,5 МБ).

## Файл
| | |
|---|---|
| Формат | glTF 2.0 binary, `EXT_meshopt_compression` + `KHR_mesh_quantization` + `EXT_texture_webp` |
| Нужен декодер | `MeshoptDecoder` (three: `three/addons/libs/meshopt_decoder.module.js`), DRACO не нужен |
| Геометрия | 1 skinned mesh `Kirill`, 10 примитивов (по материалу), **≈ 18,6 тыс. треугольников**, 12 тыс. вершин |
| Скелет | 53 кости (UE-имена: `root`, `pelvis`, `spine_01..03`, `neck_01`, `Head`, `clavicle_*`, `upperarm_*`, `lowerarm_*`, `hand_*`, пальцы, `thigh_*`, `calf_*`, `foot_*`, `ball_*`); `_l` — левая рука Кирилла (+X) |
| Материалы | `M_Skin`, `M_Shirt` (#FFD23F), `M_Shorts`, `M_Sock`, `M_Shoe`, `M_Sole`, `M_Hair`, `M_Brow`, `M_Eyes` (текстура 256²), `M_Print` (текстура 1024², alpha MASK). Все однотонные — цвет можно менять по имени |
| Текстуры | 2 шт., 20 КБ (webp) |

## Масштаб и оси
- 1 единица = 1 метр. Рост **1,90** (вместе с волосами), стопы на `y = 0`, центр между стоп в начале координат.
- Y вверх, Кирилл смотрит в **+Z** (стандарт glTF). Для раннера, где мир бежит в −Z: `model.rotation.y = Math.PI`.
- Bind-поза — T-поза. Ширина в T-позе 1,85 м; в анимациях ≈ 0,7 м.

## Морф `heavy`
`mesh.morphTargetDictionary.heavy` есть **на каждом из 10 примитивов** — ставить влияние нужно всем:
```js
const meshes = []; gltf.scene.traverse((o) => o.morphTargetDictionary?.heavy !== undefined && meshes.push(o));
function setWeight(kg) {                    // 90..190
  const h = THREE.MathUtils.clamp((kg - 90) / 100, 0, 1);
  for (const m of meshes) m.morphTargetInfluences[m.morphTargetDictionary.heavy] = h;
}
```
- `0` ≈ 90 кг (не худой — крепкий парень), `1` = 190 кг: живот, бока, спина, бёдра, руки, шея, щёки, второй подбородок.
  Шаг линейный, промежуточные значения без артефактов (нормали морфа экспортированы).
- Одежда и принт — часть той же сетки, поэтому худеют вместе с телом и не «отстают».

### `heavyPose` — руки и ноги шире на тяжёлой фигуре
Анимации сделаны для обычной фигуры; при `heavy` → 1 руки входят в живот. После `mixer.update()` и до `render()`
поверните плечи и бёдра наружу, а после рендера верните (иначе поворот будет накапливаться):
```js
const FWD = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), p = new THREE.Quaternion();
function rotateWorld(bone, angle) {
  bone.parent.getWorldQuaternion(p); q.setFromAxisAngle(FWD, angle);
  bone.quaternion.premultiply(p.clone().invert().multiply(q).multiply(p));
}
// каждый кадр: const saved = [upperarm_l, upperarm_r, thigh_l, thigh_r].map((b) => b.quaternion.clone());
rotateWorld(upperarm_l, -0.55 * h); rotateWorld(upperarm_r, 0.55 * h);
rotateWorld(thigh_l, -0.09 * h);    rotateWorld(thigh_r, 0.09 * h);
// renderer.render(...); затем вернуть saved
```
Рабочий пример — `tools/character-viewer.html`.

## Клипы
Все клипы **на месте** (без root motion): мир двигает игра, персонаж только анимируется. 30 кадров/с.

| Клип | Длина, с | Тип | Из чего сделан |
|---|---|---|---|
| `Idle` | 2,50 | цикл | UAL `Idle_Loop` |
| `Run` | 0,93 | цикл | UAL `Jog_Fwd_Loop` |
| `Sprint` | 0,67 | цикл | UAL `Sprint_Loop` |
| `Jump` | 1,43 | один раз | UAL `Jump_Start` + `Jump_Land`, ускорено ×1,3. Под время полёта игры — `action.timeScale` |
| `Slide` | 1,30 | один раз | UAL `Slide_Start` + `Slide_Loop` + `Slide_Exit`, ×1,15 |
| `Fall` | 0,83 | один раз, держать последний кадр | UAL `Hit_Knockback` — падает на спину |
| `GetUp` | 1,53 | один раз | UAL `LayToIdle` — встаёт со спины (стыкуется с `Fall`) |
| `StrafeL` / `StrafeR` | 0,40 | один раз | бег + крен корпуса, подскок, руки для баланса (ключи в скрипте). L — влево от Кирилла |
| `Squat` | 1,17 | цикл | присед с руками вперёд: IK ног, стопы стоят на месте (ключи в скрипте) |
| `Burpee` | 1,67 | цикл | стоя → упор присев → планка → упор → прыжок руки вверх (ключи в скрипте) |
| `Sneak` | 2,00 | цикл | UAL `Crouch_Fwd_Loop` — крадётся к ларьку |
| `Eat` | 1,33 | один раз | UAL `Consume` — откусывает (хот-дог крепить к `hand_r`) |
| `Celebrate` | 0,97 | цикл | руки «V» с кулаками, подпрыгивает (ключи в скрипте) |
| `Sit` | 1,67 | цикл | UAL `Sitting_Idle_Loop` (сиденье на высоте ≈ 0,5 м) |
| `Wave` | 1,47 | цикл | машет правой открытой ладонью (ключи в скрипте) |
| `Caught` | 1,37 | один раз, держать последний кадр | вздрогнул (UAL `Hit_Chest`) → руки вверх «здаюсь», дрожь |

## Как подключить (three.js)
```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/models/kirill.glb');
const kirill = gltf.scene;                                   // Group → кости + 10 SkinnedMesh
kirill.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
const mixer = new THREE.AnimationMixer(kirill);
const act = Object.fromEntries(gltf.animations.map((c) => [c.name, mixer.clipAction(c)]));
for (const n of ['Jump', 'Slide', 'StrafeL', 'StrafeR', 'Fall', 'GetUp', 'Caught', 'Eat']) {
  act[n].setLoop(THREE.LoopOnce); act[n].clampWhenFinished = true;
}
act.Run.play();
// смена: act.Jump.reset().play(); act.Run.crossFadeTo(act.Jump, 0.12, false);
```
- Сайт: `window.__zkPlatform.setHero(kirill)` (место под персонажа на перроне у S1), клип `Idle`, вес из табло.
  Проверено на текущем `main` (кадры `docs/review/s3/3/platform-*.webp`): масштаб и свет перрона подходят без правок.
  Чтобы Кирилл дышал, циклу `frame()` в `src/scene/platform.js` нужен `mixer.update(dt)` — это правка S1/S6, в этом PR `src/` не трогаю.
- `frustumCulled = false` — у SkinnedMesh bounding box считается по bind-позе, иначе в прыжке может пропасть.
- Кости для реквизита: `hand_r` (хот-дог), `Head` (шапка машиниста), `spine_03` (рюкзак).

## Производительность (ноутбук Олега, Intel HD 520)
`tools/character-fps.mjs`: Chromium на аппаратном GPU (ANGLE/D3D11, «Intel HD Graphics 520»), без vsync, 600 кадров
после прогрева, сцена просмотрщика с тенью 1024² и туманом:

| Сцена | fps (без ограничения vsync) | 95-й перцентиль кадра |
|---|---|---|
| Run, 190 кг, 1440×900 | 163 | 10,9 мс |
| Run, 90 кг, 1440×900 | 215 | 18,4 мс |
| Run, 140 кг, 390×844 | 221 | 7,0 мс |
| Burpee, 190 кг, 1440×900 | 98 | 14,2 мс |

Т.е. 60 fps держится с запасом. Загрузка модели из кэша ≈ 1,1 с вместе с разбором three.js.

## Пересборка
```bash
node tools/blender/render-print.mjs              # текстура принта (нужны playwright и public/fonts)
bash tools/blender/build.sh [путь к vendor]       # Blender 5.3 -b + gltf-transform → public/models/kirill.glb
```
- `tools/blender/build_kirill.py` — всё в одном скрипте: импорт, мультяшная форма (голова ×1,27, сглаживание
  «супергеройского» рельефа), одежда (разрез плоскостями, толщина ткани и кромки), принт, морф `heavy`, клипы, экспорт.
  Параметры (рост, цвета, толщины, сила морфа) — константы в начале файла.
- Сжатие: `gltf-transform optimize --compress meshopt --texture-compress webp --palette false` (материалы по именам).
- Просмотр: статический сервер из корня репо → `/tools/character-viewer.html` (`?clip=Run&heavy=0.5&cam=back&ui=0`).
- Скриншоты для критики: `node tools/character-shots.mjs <url> docs/review/s3/<n>`.

## Известные ограничения
- Лицо — полуреалистичное от Quaternius (голова увеличена, лёгкая улыбка); полноценно мультяшных глаз нет.
- На 190 кг в позах с руками у тела (Sit, Eat) рука может касаться живота — `heavyPose` это смягчает.
- Принт и знак — растр 1024², на крупном плане 1440×900 чёткий, ближе — мягче.
