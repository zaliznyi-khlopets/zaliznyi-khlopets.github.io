# Ассеты: источники и лицензии

Только бесплатное с лицензией CC0 / OFL / MIT. Исходники сторонних паков в репозиторий не кладём —
они лежат у Олега в `zaliznyi-khlopets-refs/vendor/` (рядом с репо) и нужны только для пересборки.

| Ассет | Что взяли | Источник | Лицензия | Где в проекте |
|---|---|---|---|---|
| Скан Кирилла (S3b) | меш и текстура из image-to-3D по T-позе, которую Олег сделал в Tripo Studio (картинка, не экспорт модели); лицо и волосы спереди — та же картинка, спроецированная в Blender | модель TRELLIS-image-large (Microsoft), запуск на бесплатном HF Space `trellis-community/TRELLIS` (ZeroGPU, аккаунт Олега), 05.12.2026: https://huggingface.co/microsoft/TRELLIS-image-large | MIT (код и веса) | `public/models/kirill.glb` |
| Худое лицо Кирилла (S3c) | личное фото Кирилла после похудения, которое Олег прислал в чат (не кадр СТБ); в репо — только овал лица, перенесённый на развёртку модели | Олег (семейное фото), 06.12.2026; обработка — локально в Blender, во внешние сервисы не отправлялось | с разрешения Олега, только для этого проекта | `public/models/kirill-thin.webp` |
| Quaternius — Universal Base Characters [Standard] | `Superhero_Male_FullBody.gltf` (тело, глаза, брови, скелет), `Hair_SimpleParted.gltf`, `T_Eye_Brown.png` | https://quaternius.itch.io/universal-base-characters (страница пака: https://quaternius.com/packs/universalbasecharacters.html) | CC0 1.0 | скелет в `kirill.glb`; тренер `public/models/coach.glb` (прежний мультяшный Кирилл S3: форма, одежда, морф) |
| Quaternius — Universal Animation Library [Standard] | клипы `Idle_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`, `Jump_Start`, `Jump_Land`, `Slide_*`, `Hit_Knockback`, `LayToIdle`, `Crouch_Fwd_Loop`, `Consume`, `Sitting_Idle_Loop`, `Hit_Chest` (версия без root motion) | https://quaternius.itch.io/universal-animation-library | CC0 1.0 | анимации в `kirill.glb` |
| Quaternius — Universal Animation Library 2 [Standard] | импортируется вместе с UAL1 (общий скелет); часть клипов выше — из него | https://quaternius.itch.io/universal-animation-library-2 | CC0 1.0 | анимации в `kirill.glb` |
| Fixel Display ExtraBold (MacPaw) | надпись «ЗАЛІЗНИЙ ХЛОПЕЦЬ» на футболке, растр в текстуре | `public/fonts/` (добавила S1), https://fixel.macpaw.com | SIL OFL 1.1 | `tools/blender/shirt_print.png` → текстура в `kirill.glb` |
| Знак «рейки-Ж» | принт на спине | `public/mark.svg` (свой, S1) | наш | `tools/blender/shirt_print.png` |
| Парк поездов (S5-W) | ЕКр1 «Тарпан», ЕР9, HRCS2, EJ675, ЧС2/ЧС4/ЧС8, ВЛ80, 2ТЭ116, ЧМЭ3, купе, плацкарт, крытый, цистерна, хоппер, полувагон | свои, скрипты `tools/forma/trains.mjs` → `tools/forma/build.mjs` | наш | `public/models/trains/park.glb`, `tarpan.glb` |
| Мир и символы городов (S5-W) | заборы со своим граффити, гаражи, хаты, хрущёвки, деревья, депо, перроны, мост; вокзалы, Держпром, Біла альтанка, колона Слави, Батьківщина-мати, арка, дзвіниця, финишная арка — low-poly «по мотивам», без надписей | свои, скрипты `tools/forma/world.mjs` | наш | `public/models/world/*.glb` |
| Forma (`forma-3d` 0.4.5) | только инструмент сборки моделей (WASM-движок CSG), devDependency; в бандл сайта не попадает | https://github.com/wrong-nebula/forma | GPL-3.0-or-later (на результат — наши GLB — не распространяется) | `package.json` devDependencies |
| Реквизит (S4) | платформа, светофоры, опоры, рампа, фонарь | свои, `tools/blender/build_trains.py` из примитивов | наш | в `park.glb` |
| Бонусы (S4) | вода, брокколи, гантеля, кроссовки, бургер, хот-дог, газировка, шаурма | свои, тот же скрипт | наш | `public/models/items.glb` |
| Звуки игры (S4) | все звуки | синтез WebAudio в `src/game/audio.js`, файлов нет | наш | — |
| Тренер в игре (S4, S3b) | прежняя модель S3 (Quaternius, обычное лицо), перекраска, кепка и свисток | вымышленный персонаж, не реальный тренер шоу | наш (на основе CC0 выше) | `public/models/coach.glb`, `src/game/hero.js` |

Скачаны бесплатные версии [Standard] 03.12.2026 (zip из itch.io, «name your own price», цена 0).
Файлы `License*.txt` внутри архивов подтверждают CC0. Логотипов СТБ, шоу и Укрзалізниці в ассетах нет.
Поезда — по мотивам украинских силуэтов и ливрей (ЕКр1, ЕР9, HRCS2, EJ675, ЧС, ВЛ80, 2ТЭ116, ЧМЭ3), без логотипов, номеров и бортовых надписей. Фото-текстур в мире нет: всё — вершинные цвета и процедурные canvas-текстуры.
Kenney Train Kit / Food Kit в итоге не понадобились — не используются.
Референс внешности (`kirill-start-stb-card.webp`, фото СТБ) — только смотреть, в репо и в модель не попадает.
T-поза из Tripo (`kirill-tripo-tpose.jpg`) лежит вне репо; она отправлялась во внешний сервис — HF Space TRELLIS
(Hugging Face, Microsoft/сообщество) — для генерации меша. TRELLIS.2 без PRO-подписки не запускается (лимит GPU), взят TRELLIS v1.
