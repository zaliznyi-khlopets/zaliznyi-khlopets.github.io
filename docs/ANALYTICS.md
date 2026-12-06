# Аналітика (власна, без cookies і банера згоди)

Мета: Олег бачить у боті, скільки людей приходить із Instagram/TikTok, доходить до гри, донатить і повертається. Персональних даних нема.

## Що зберігається
Таблиця `public.analytics_events` (RLS закрита, anon не читає і не пише напряму): час, `visitor` (sha256 від випадкового id з localStorage + серверний перець), `session` (випадковий id вкладки), `name`, `props` (jsonb ≤ 600 байт), `source` (лише категорія: `instagram | tiktok | telegram | other`).
Не зберігаються: user agent, IP, повний referrer, ніки, суми донатів, текст з форм. У `page_open` йде лише домен реферера (`ref`), utm (`utm_s/_m/_c`, ≤ 40 символів) і `d` (`m` телефон / `d` десктоп).
Чистка: pg_cron `purge-old-analytics` видаляє події старші 400 днів.

## Клієнт
Одна точка входу: `src/analytics.js` → `track(name, props)`. Події йдуть пачкою (до 25) раз на 2,5 с і при `pagehide`/`visibilitychange` (`fetch keepalive`, для старих вебвью `sendBeacon`). Помилки мережі й будь-які винятки ковтаються: сайт і гра працюють без Supabase.
На `localhost`/dev і в `?mock=` нічого не шле; для перевірки додати `?track=on` (і підставити свій `zk:vid`, щоб не плодити випадкових візитерів).
Джерело: user agent вшитого браузера (Instagram, TikTok/BytedanceWebview, Telegram) → `utm_source` → referrer → `other`. Між головною й грою в одній вкладці джерело зберігається в `sessionStorage`.

## Події (білий список у `private.track_events`, інші мовчки відкидаються)
| Назва | Де | props |
|---|---|---|
| `page_open` | головна, гра | `p` (`home`/`game`), `d`, `ref`, `utm_s`, `utm_m`, `utm_c` |
| `section_view` | головна, IntersectionObserver ≥ 25 % | `s`: `tablo`, `forecast`, `game`, `route` (`#marshrut`), `footer`, `avenue` |
| `cta_click` | будь-який `[data-track]` | `id` |
| `social_click` | соцмережі в підвалі | `s` (домен) |
| `forecast_submit` | прогноз відправлено | |
| `game_nogl`, `game_start` | гра | `m` (`day`/`free`) |
| `cutscene_view`, `cutscene_skip` | **викликає сесія катсцени:** `track('cutscene_view')` / `track('cutscene_skip')` у `hooks.beforeRun` | |
| `run_end` | кінець забігу | `dist` (м), `st` (станція 0–3), `why` (`crash`/`coach`/`finish`), `kg` |
| `result_shown` | показано екран результату | |
| `run_again` | «Ще раз» | |
| `share` | поділився | `k`: `card`, `link`, `story_board`, `story_forecast` |
| `avenue_click` | «Подивитися роботи брата» | `where` |
| `train_click`, `ticket_code`, `jar_open`, `ticket_issued`, `ticket_share` | донати | `from`/`via` |

Новий тип події = додати ім'я в масив `names` у міграції (нова міграція з `create or replace function`) і в цю таблицю.

## Бот
`/stats` (лише власник): за сьогодні (за Києвом) / 7 днів / весь час. Усередині кожного вікна: унікальні відвідувачі; **строга воронка** відкрив → доскролив до гри → почав гру → результат → «Сісти на потяг» → квиток (кожен крок рахує лише тих, хто пройшов попередній; у дужках % від попереднього кроку); джерела за першою подією візитера; D1 і D7 (частка когорти, що повернулась рівно через 1 / 7 днів; для когорт, які ще не доросли, «—»); кліки на Avenue. Звіт у понеділок о 10:00 теж іде цим форматом.
Читає бот через `public.bot_analytics()` (security definer, виконання лише для service_role). Тести: `supabase/tests/analytics.sql` (SQL, в транзакції з відкатом) і `node --test supabase/functions/tg-bot/`.

## Обмеження
- Повернення (D1/D7) тримається на localStorage: вбудований браузер Instagram/TikTok може його чистити, тоді візитер рахується новим. Цифра занижена, не завищена.
- Старі `public.events` / `log_event` лишаються в базі, але сайт у них більше не пише.
