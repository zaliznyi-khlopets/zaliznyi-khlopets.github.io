# Контракт данных (Supabase)

Проект `zaliznyi-khlopets`, ref `ivdikiopsyhcqkggezid`, регион eu-central-1. Всё, что нужно сайту и игре, — RPC-функции.
Сайт ходит **только** в них (и, при желании, в чтение `weigh_ins`). Ни токенов, ни секретов на клиенте нет.

```
URL   = https://ivdikiopsyhcqkggezid.supabase.co
KEY   = sb_publishable_Vxo7SeXbTpAVy8qcKJgNgA_8P-uo9xP     // публичный ключ, его можно коммитить
```

Вызов (supabase-js или голый fetch, одинаково):

```js
import { createClient } from '@supabase/supabase-js'
const sb = createClient(URL, KEY, { auth: { persistSession: false } })
const { data, error } = await sb.rpc('get_state')          // data — JSON из таблицы ниже

// без библиотеки (экономит ~40 КБ gzip):
const rpc = (fn, args = {}) => fetch(`${URL}/rest/v1/rpc/${fn}`, {
  method: 'POST',
  headers: { apikey: KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify(args),
}).then(r => r.json())
```

**Рекомендация S1:** `src/data.js` — на голом `fetch`, без supabase-js (бюджет JS главной ≤ 180 КБ gzip).

## Общие правила

- Ожидаемые ошибки приходят как **HTTP 200** и `{"ok": false, "error": "<код>"}`. Исключения HTTP (4xx/5xx) — только если сеть/сервер упали: показывать «щось пішло не так» и офлайн-состояние.
- Время — по серверу. Клиентским часам не верить: `get_state().server_time` для отсчёта. «День» и «неделя» — по **Киеву** (неделя с понедельника).
- Числа веса — `numeric` с одним знаком (JSON: `190.0`), всегда парсить как число.
- **device_id** — случайная строка, которую клиент один раз генерирует и хранит в `localStorage` (`crypto.randomUUID()`, 8–64 символа `[A-Za-z0-9_-]`).
  В базе хранится только `sha256(pepper:device_id)`, исходное значение не сохраняется. Очистил хранилище — стал «новым устройством» (честный лимит «один прогноз с устройства»).
- Опубликованное сайт видит только когда `publish_at <= now()`. Запланированные публикации сайту **не видны даже по существованию**, поэтому `get_state` надо **перечитывать**: при открытии, при возврате на вкладку (`visibilitychange`), раз в 2–5 минут в ночь эфира (в воскресенье 19:00–23:00 по Киеву; в остальное время реже).

## Функции

### `get_state()` → состояние сайта одним запросом
```json
{
  "server_time": "2026-12-03T00:40:22+00:00",
  "weights": [{"episode":1,"weight_kg":190.0,"aired_on":"2026-10-04","published_at":"2026-10-04T16:00:00+00:00"}],
  "current": {"episode":1,"weight_kg":190.0,"lost_total_kg":0.0,"lost_week_kg":0.0,"lost_percent":0.0},
  "finale": {"air_at": null, "forecast_open": true, "result_published": false, "result_kg": null},
  "day": {"seed": 20261203, "date": "2026-12-03", "next_seed_at": "2026-12-03T22:00:00+00:00"}
}
```
- `weights` — только опубликованные, по возрастанию `episode`. `aired_on` = дата эфира (воскресенья от 04.10.2026).
- `current` — последний опубликованный (`null`, если пусто). `lost_*` считается от первого эфира; `lost_week_kg` — к предыдущему эфиру. 
- `finale.air_at` — дата эфира финала (`null`, пока Олег не задал). **Отсчёт показывать, только если не `null`.**
- `finale.forecast_open` — `false` после начала эфира финала **или** после того, как Олег ввёл итог. Тогда прогноз показываем как «закрито», режим «Дивимось фінал на СТБ».
- `finale.result_published` / `result_kg` — итог виден только после своего `publish_at`. До этого `result_kg` всегда `null`.
- `day.seed` — число `YYYYMMDD` по Киеву, одна трасса «Рейса дня» на сутки; в полночь по Киеву (`next_seed_at`) меняется.

### `get_forecast_stats()` → «народный прогноз» (после раскрытия итога финала)
До `finale_result_publish_at <= now()` статистика закрыта:
```json
{"result_published": false, "total": 0, "median": null, "mean": null, "bin_size": 2, "bins": []}
```
После раскрытия финала:
```json
{"result_published": true, "total": 124, "median": 112.0, "mean": 113.4, "bin_size": 2, "bins": [[100,3],[102,9],[104,22]]}
```
`bins` — только непустые корзины `[нижняя_граница_кг, количество]`, шаг 2 кг (`[104,22]` = 104.0–105.9). Пустые клиент достраивает нулями. При `total = 0` `median`/`mean` = `null`.

### `submit_forecast(p_device_id, p_weight_kg, p_nick?)`
Один прогноз на устройство, пока `forecast_open`. Вес 60–250 (округляется до 0.1). Ник по желанию: 1–20 символов, фильтр мата.
- Успех: `{"ok":true,"forecast":{"weight_kg":112.0,"nick":"Аня"|null}}`
- Ошибки: `bad_device`, `bad_weight`, `closed` (прогноз закрыт), `already_submitted` (+ `forecast` с прежним значением — показываем его карточку), `already_voted` (повтор в инкогнито с того же IP+браузера или второй анонимный с того же IP за 24 ч), `ip_limit` (превышен лимит 3/час или 5/сутки на сеть), `nick_taken` (такой `@ник` уже голосовал), `nick_empty`/`nick_too_long`/`nick_chars`/`nick_rejected`, `busy` (временно много запросов — повторить через пару секунд).

### `get_my_forecast(p_device_id)`
`{"found":false}` или `{"found":true,"forecast":{"weight_kg":..,"nick":..,"created_at":..},"result":null | {"rank":3,"diff_kg":0.6}}`.
`result` заполняется после раскрытия итога (место среди всех прогнозов и отклонение). Вызывать при загрузке, чтобы показать «твій прогноз».

### `get_finale(p_device_id?)` → «Ночь финала»
До раскрытия: `{"result_published": false}`. После:
```json
{"result_published": true, "result_kg": 104.6, "total": 840,
 "top": [{"pos":1,"nick":"Аня","weight_kg":104.6,"diff_kg":0.0}],       // до 10, ближайшие; при равенстве — кто раньше
 "me": {"pos":57,"nick":null,"weight_kg":110.0,"diff_kg":5.4} | null}    // если передан device_id и прогноз есть
```
`nick` может быть `null` (ник не задан или убран через `/del`) — показывать «Гість».

### `submit_record(p_device_id, p_nick, p_kg, p_distance_m, p_duration_ms, p_seed)`
Рекорд «Рейса дня». `p_seed` — `day.seed` из `get_state` **на момент старта забега** (принимается сегодняшний, а в первые 30 минут после полуночи — вчерашний). `p_kg` — сброшено кг за забег, `p_duration_ms` — реальная длительность забега.
- Успех: `{"ok":true,"nick":"Аня","rank_day":4,"rank_week":9}` (места среди устройств, лучший результат каждого).
- Ошибки: `bad_device`, `nick_*`, `bad_values` (вне диапазонов), `implausible` (результат не бьётся с длительностью), `bad_seed`, `too_fast` (забег раньше, чем мог закончиться предыдущий), `rate_limited` (>100 в сутки), `busy`.
- **Пороги правдоподобия** (таблица `settings`, меняются без деплоя): длительность 5 с … 30 мин; `kg` ≤ 150; ≤ 2 кг/с; ≤ 60 м/с. Если игра в нормальных забегах выходит за них — S4 пишет дирижёру, я поправлю цифры.
- Ранжирование: больше кг → быстрее → раньше.

### `get_leaderboard(p_period, p_limit?, p_device_id?)`
`p_period`: `'day'` | `'week'`; `p_limit` 1–50 (по умолчанию 20).
```json
{"ok":true,"period":"day","from":"2026-12-03","seed":20261203,"total":57,
 "entries":[{"pos":1,"nick":"Аня","kg":27.5,"distance_m":900,"duration_ms":60000}],
 "me":{"pos":4,"nick":"Аня","kg":20.1,"distance_m":700,"duration_ms":55000} | null}
```
Ошибка: `bad_period`. Одна строка на устройство (его лучший результат). Скрытые ботом (`/del`) не показываются.
У каждой записи есть `honor: true|false` — «Почесний пасажир» (донат ≥ 50 ₴ по квитку с этого устройства).

### Маршрут до фіналу (донат-банка)
Конфиг станций, цели и порогов — `supabase/functions/_shared/donate-route.js` (один на сайт, игру и Edge Functions).
- `get_route()` → `{ok, server_time, total_kop, jar_at, linked, count, passengers:[{nick, tier:"honor|wagon", seat}]}`. Сумма — публичная, по пассажирам только уровень, без сумм.
- `create_ticket(p_device_id, p_nick)` → `{ok, code:"ЗХ-4821", nick}`; ошибки: ник как в рекордах, `rate_limited` (10 кодов в сутки на устройство), `busy`.
- `get_ticket(p_device_id, p_code)` → `{ok, code, nick, linked, status:"waiting|small|boarded", tier, seat, station, at}`; чужое устройство → `not_found`.
Edge Function `mono-jar` (pg_cron раз в минуту): публичная сумма банки без токена; с секретом `MONO_TOKEN` — выписка банки, код из комментария привязывается к квитку. Храним только код, сумму, время и id операции (не имя и не комментарий).

### `log_event(p_type, p_source?, p_medium?, p_campaign?, p_device_id?)`
Аналитика, «выстрелил и забыл» (не блокировать UI, ошибки игнорировать). `p_type` — `^[a-z][a-z0-9_]{1,31}$`.
`p_source/medium/campaign` — из `utm_*` или `document.referrer`-хоста, ≤ 64 символов, приводятся к нижнему регистру.
Ответ `{"ok":true}` или `{"ok":false,"error":"bad_type|rate_limited|busy"}`.

**Договорные типы событий** (по ним считает `/stats`; новые можно добавлять без миграций):
`visit` (открытие страницы, один раз за загрузку, с источником), `game_start`, `game_finish`, `forecast_submit`, `story_download`, `support_click`, `social_click`.

### `check_nick(p_nick)` → проверка ника на лету
`{"nick":"Аня"}` (нормализованный, пробелы схлопнуты) или `{"error":"nick_empty|nick_too_long|nick_chars|nick_rejected"}`.
Не дёргать на каждую букву: по blur или с debounce ≥ 400 мс.

## Фильтр ников
Макс. 20 символов. Запрещены управляющие и невидимые символы, `<>&"\`, ссылки (`http`, `www`, `t.me`, `.com` …). Мат (укр/рус/англ) ловится с учётом замены латиницы/кириллицы
(`xуй`, `p1зда`), цифр-«leet», разделителей (`х.у.й`, `х у й`) и растянутых букв (`fuuuck`). Безобидные слова проходят (`Сукачов`, `Херсон`, `Бляшка`).
Вместо молчаливого отказа показывайте дружелюбное «Цей нік не підійде, спробуй інший» (для всех `nick_rejected`/`nick_chars`).

## Прямое чтение (необязательно)
`GET /rest/v1/weigh_ins?select=episode,weight_kg,publish_at&order=episode` с тем же ключом — тоже вернёт только опубликованное (RLS). Остальные таблицы анониму закрыты целиком.

## Что пишет бот (для справки S1/S6)
Олег управляет данными через Telegram: вес эфира (`168.4 ефір 10` → «зараз / нд 21:30»), дата эфира финала, итог финала, `/del нік`, `/stats`. Подробности — `docs/BOT.md`.
Пока Олег не внёс первый вес, на сайте только стартовая запись: эфир 1 — 190 кг («оновлюється після кожного ефіру»).

## Состояния, которые обязан показать клиент
- `weights` из одной записи (старт) — «Оновлюється після кожного ефіру».
- `finale.air_at = null` — без отсчёта. `forecast_open=false` и `result_published=false` — «Дивимось фінал на СТБ».
- Нет сети / HTTP-ошибка — офлайн-состояние, кеш последнего `get_state` в `localStorage`.
- `submit_*` вернул `busy` — повторить через 2–3 с, максимум 2 раза.
- 0 прогнозов / 10 000 прогнозов — гистограмма выдерживает обе крайности (`bins` ≤ 95 штук).

## Схема (кратко)
`weigh_ins(episode, weight_kg, publish_at)` · `settings` (1 строка: `finale_air_at`, `finale_result_kg`, `finale_result_publish_at`, пороги рекордов) ·
`forecasts(device_hash, nick, weight_kg)` · `records(device_hash, nick, kg, distance_m, duration_ms, day_seed, day, hidden)` ·
`events(type, source, medium, campaign)` (хранится 120 дней) · `bot_chats`, `bot_invites`. Миграции — `supabase/migrations/`, с откатом в комментариях.
