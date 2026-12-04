# Ассеты: источники и лицензии

Только бесплатное с лицензией CC0 / OFL / MIT. Исходники сторонних паков в репозиторий не кладём —
они лежат у Олега в `zaliznyi-khlopets-refs/vendor/` (рядом с репо) и нужны только для пересборки.

| Ассет | Что взяли | Источник | Лицензия | Где в проекте |
|---|---|---|---|---|
| Quaternius — Universal Base Characters [Standard] | `Superhero_Male_FullBody.gltf` (тело, глаза, брови, скелет), `Hair_SimpleParted.gltf`, `T_Eye_Brown.png` | https://quaternius.itch.io/universal-base-characters (страница пака: https://quaternius.com/packs/universalbasecharacters.html) | CC0 1.0 | `public/models/kirill.glb` (переделано: форма, одежда, морф) |
| Quaternius — Universal Animation Library [Standard] | клипы `Idle_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`, `Jump_Start`, `Jump_Land`, `Slide_*`, `Hit_Knockback`, `LayToIdle`, `Crouch_Fwd_Loop`, `Consume`, `Sitting_Idle_Loop`, `Hit_Chest` (версия без root motion) | https://quaternius.itch.io/universal-animation-library | CC0 1.0 | анимации в `kirill.glb` |
| Quaternius — Universal Animation Library 2 [Standard] | импортируется вместе с UAL1 (общий скелет); часть клипов выше — из него | https://quaternius.itch.io/universal-animation-library-2 | CC0 1.0 | анимации в `kirill.glb` |
| Fixel Display ExtraBold (MacPaw) | надпись «ЗАЛІЗНИЙ ХЛОПЕЦЬ» на футболке, растр в текстуре | `public/fonts/` (добавила S1), https://fixel.macpaw.com | SIL OFL 1.1 | `tools/blender/shirt_print.png` → текстура в `kirill.glb` |
| Знак «рейки-Ж» | принт на спине | `public/mark.svg` (свой, S1) | наш | `tools/blender/shirt_print.png` |
| Парк поездов и реквизит (S4) | «Тарпан», электричка, электровоз, тепловоз, вагоны, цистерна, платформа, светофоры, опоры, рампа, фонарь | свои, собраны скриптом `tools/blender/build_trains.py` из примитивов | наш | `public/models/trains/park.glb` |
| Бонусы (S4) | вода, брокколи, гантеля, кроссовки, бургер, хот-дог, газировка, шаурма | свои, тот же скрипт | наш | `public/models/items.glb` |
| Звуки игры (S4) | все звуки | синтез WebAudio в `src/game/audio.js`, файлов нет | наш | — |
| Тренер в игре (S4) | клон скелета Кирилла с другой формой, кепкой и свистком | вымышленный персонаж, не реальный тренер шоу | наш (на основе CC0 выше) | `src/game/hero.js` |

Скачаны бесплатные версии [Standard] 03.12.2026 (zip из itch.io, «name your own price», цена 0).
Файлы `License*.txt` внутри архивов подтверждают CC0. Логотипов СТБ, шоу и Укрзалізниці в ассетах нет.
Поезда — по мотивам украинских силуэтов и ливрей (ЕКр1, ЕР9, ЧС, ЧМЕ3), без логотипов, номеров и бортовых надписей.
Kenney Train Kit / Food Kit в итоге не понадобились — не используются.
Референс внешности (`kirill-start-stb-card.webp`, фото СТБ) — только смотреть, в репо и в модель не попадает.
