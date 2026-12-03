-- Публичные RPC. Логика живёт в private (security definer), в public лежат тонкие
-- security invoker обёртки, чтобы security advisor не ругался на definer-функции для anon.
-- Все ожидаемые ошибки возвращаются как {"ok":false,"error":"<код>"} с HTTP 200.
-- ROLLBACK (вручную):
--   drop function if exists public.get_state(), public.get_forecast_stats(), public.submit_forecast(text,numeric,text),
--     public.get_my_forecast(text), public.get_finale(text), public.submit_record(text,text,numeric,int,int,int),
--     public.get_leaderboard(text,int,text), public.log_event(text,text,text,text,text), public.check_nick(text);
--   drop function if exists private.get_state(), private.get_forecast_stats(), private.submit_forecast(text,numeric,text),
--     private.get_my_forecast(text), private.get_finale(text), private.submit_record(text,text,numeric,int,int,int),
--     private.get_leaderboard(text,int,text), private.log_event(text,text,text,text,text), private.board_rows(date,date),
--     private.device_hash(text), private.forecast_open(), private.kyiv_today();

-- Функции фильтра читают закрытую таблицу private.bad_stems, поэтому definer.
alter function private.nick_is_bad(text) security definer;
alter function private.clean_nick(text) security definer;

create function private.kyiv_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Europe/Kyiv')::date $$;

create function private.device_hash(p_device_id text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare pepper text;
begin
  if p_device_id is null or p_device_id !~ '^[A-Za-z0-9_-]{8,64}$' then return null; end if;
  select s.pepper into pepper from public.settings s where s.id;
  return encode(extensions.digest(pepper || ':' || p_device_id, 'sha256'), 'hex');
end $$;

-- Прогноз открыт, пока итог финала не введён и не наступил эфир финала.
create function private.forecast_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select s.finale_result_kg is null and (s.finale_air_at is null or now() < s.finale_air_at)
  from public.settings s where s.id $$;

-- Лучший результат каждого устройства за период, ранжированный (kg desc, быстрее, раньше).
create function private.board_rows(p_from date, p_to date)
returns table (pos bigint, device_hash text, nick text, kg numeric, distance_m int, duration_ms int)
language sql stable security definer set search_path = '' as $$
  select row_number() over (order by b.kg desc, b.duration_ms asc, b.created_at asc),
         b.device_hash, b.nick, b.kg, b.distance_m, b.duration_ms
  from (
    select distinct on (r.device_hash) r.*
    from public.records r
    where r.day between p_from and p_to and not r.hidden
    order by r.device_hash, r.kg desc, r.duration_ms asc, r.created_at asc
  ) b $$;

create function private.get_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.settings;
  today date := private.kyiv_today();
  w jsonb; cur jsonb; first_kg numeric; last_kg numeric; prev_kg numeric; last_ep int;
  fin_pub boolean;
begin
  select * into s from public.settings where id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'episode', x.episode, 'weight_kg', x.weight_kg,
           'aired_on', s.episode1_date + 7 * (x.episode - 1), 'published_at', x.publish_at
         ) order by x.episode), '[]'::jsonb)
    into w from public.weigh_ins x where x.publish_at <= now();
  select (e->>'weight_kg')::numeric into first_kg from jsonb_array_elements(w) e order by (e->>'episode')::int asc limit 1;
  select (e->>'weight_kg')::numeric, (e->>'episode')::int into last_kg, last_ep from jsonb_array_elements(w) e order by (e->>'episode')::int desc limit 1;
  select (e->>'weight_kg')::numeric into prev_kg from jsonb_array_elements(w) e order by (e->>'episode')::int desc offset 1 limit 1;
  if last_kg is not null then
    cur := jsonb_build_object(
      'episode', last_ep, 'weight_kg', last_kg,
      'lost_total_kg', round(first_kg - last_kg, 1),
      'lost_week_kg', round(coalesce(prev_kg, last_kg) - last_kg, 1),
      'lost_percent', round((first_kg - last_kg) / first_kg * 100, 1));
  end if;
  fin_pub := s.finale_result_publish_at is not null and s.finale_result_publish_at <= now();
  return jsonb_build_object(
    'server_time', now(),
    'weights', w,
    'current', cur,
    'finale', jsonb_build_object(
      'air_at', s.finale_air_at,
      'forecast_open', private.forecast_open(),
      'result_published', fin_pub,
      'result_kg', case when fin_pub then s.finale_result_kg end),
    'day', jsonb_build_object(
      'seed', to_char(today, 'YYYYMMDD')::int,
      'date', today,
      'next_seed_at', (today + 1)::timestamp at time zone 'Europe/Kyiv'));
end $$;

create function private.get_forecast_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', (select count(*) from public.forecasts),
    'median', (select round(percentile_cont(0.5) within group (order by weight_kg)::numeric, 1) from public.forecasts),
    'mean', (select round(avg(weight_kg), 1) from public.forecasts),
    'bin_size', 2,
    'bins', (select coalesce(jsonb_agg(jsonb_build_array(b, c) order by b), '[]'::jsonb)
             from (select (floor(weight_kg / 2) * 2)::int b, count(*) c from public.forecasts group by 1) h)) $$;

create function private.submit_forecast(p_device_id text, p_weight_kg numeric, p_nick text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare h text := private.device_hash(p_device_id); v_nick text; c jsonb; w numeric; existing public.forecasts; recent int;
begin
  if h is null then return jsonb_build_object('ok', false, 'error', 'bad_device'); end if;
  if p_weight_kg is null or p_weight_kg < 60 or p_weight_kg > 250 then
    return jsonb_build_object('ok', false, 'error', 'bad_weight');
  end if;
  w := round(p_weight_kg, 1);
  if not private.forecast_open() then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if btrim(coalesce(p_nick, '')) <> '' then
    c := private.clean_nick(p_nick);
    if c ? 'error' then return jsonb_build_object('ok', false, 'error', c->>'error'); end if;
    v_nick := c->>'nick';
  end if;
  select * into existing from public.forecasts where device_hash = h;
  if found then
    return jsonb_build_object('ok', false, 'error', 'already_submitted',
      'forecast', jsonb_build_object('weight_kg', existing.weight_kg, 'nick', case when existing.nick_hidden then null else existing.nick end));
  end if;
  select count(*) into recent from (select 1 from public.forecasts where created_at > now() - interval '1 minute' limit 300) q;
  if recent >= 300 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  insert into public.forecasts (device_hash, nick, weight_kg) values (h, v_nick, w) on conflict (device_hash) do nothing;
  return jsonb_build_object('ok', true,
    'forecast', jsonb_build_object('weight_kg', w, 'nick', v_nick),
    'total', (select count(*) from public.forecasts));
end $$;

-- Прогноз этого устройства (+ место, когда итог финала уже опубликован).
create function private.get_my_forecast(p_device_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare h text := private.device_hash(p_device_id); f public.forecasts; s public.settings; fin_pub boolean; me jsonb;
begin
  if h is null then return jsonb_build_object('found', false); end if;
  select * into f from public.forecasts where device_hash = h;
  if not found then return jsonb_build_object('found', false); end if;
  select * into s from public.settings where id;
  fin_pub := s.finale_result_publish_at is not null and s.finale_result_publish_at <= now();
  if fin_pub then
    select jsonb_build_object('rank', q.rnk, 'diff_kg', q.diff) into me from (
      select device_hash, rank() over (order by abs(weight_kg - s.finale_result_kg)) rnk,
             round(abs(weight_kg - s.finale_result_kg), 1) diff
      from public.forecasts) q where q.device_hash = h;
  end if;
  return jsonb_build_object('found', true,
    'forecast', jsonb_build_object('weight_kg', f.weight_kg, 'nick', case when f.nick_hidden then null else f.nick end, 'created_at', f.created_at),
    'result', me);
end $$;

-- Итог финала: только когда опубликован. Топ-10 угадавших (ближе всех, при равенстве — кто раньше).
create function private.get_finale(p_device_id text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.settings; h text := private.device_hash(p_device_id);
begin
  select * into s from public.settings where id;
  if s.finale_result_publish_at is null or s.finale_result_publish_at > now() then
    return jsonb_build_object('result_published', false);
  end if;
  return (
    with r as (
      select f.device_hash, case when f.nick_hidden then null else f.nick end nick, f.weight_kg, f.created_at,
             round(abs(f.weight_kg - s.finale_result_kg), 1) diff,
             rank() over (order by abs(f.weight_kg - s.finale_result_kg)) pos,
             row_number() over (order by abs(f.weight_kg - s.finale_result_kg), f.created_at) rn
      from public.forecasts f)
    select jsonb_build_object(
      'result_published', true,
      'result_kg', s.finale_result_kg,
      'total', (select count(*) from r),
      'top', (select coalesce(jsonb_agg(jsonb_build_object('pos', pos, 'nick', nick, 'weight_kg', weight_kg, 'diff_kg', diff) order by rn), '[]'::jsonb) from r where rn <= 10),
      'me', (select jsonb_build_object('pos', pos, 'nick', nick, 'weight_kg', weight_kg, 'diff_kg', diff) from r where device_hash = h)));
end $$;

create function private.submit_record(p_device_id text, p_nick text, p_kg numeric, p_distance_m int, p_duration_ms int, p_seed int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.settings; h text := private.device_hash(p_device_id); c jsonb; v_nick text;
  today date := private.kyiv_today(); seed_day date; last_at timestamptz; n int; secs numeric; kg_r numeric;
begin
  if h is null then return jsonb_build_object('ok', false, 'error', 'bad_device'); end if;
  select * into s from public.settings where id;
  c := private.clean_nick(p_nick);
  if c ? 'error' then return jsonb_build_object('ok', false, 'error', c->>'error'); end if;
  v_nick := c->>'nick';
  if p_kg is null or p_distance_m is null or p_duration_ms is null or p_seed is null
     or p_kg < 0 or p_kg > s.rec_max_kg or p_distance_m < 0 or p_distance_m > 100000
     or p_duration_ms < s.rec_min_duration_ms or p_duration_ms > s.rec_max_duration_ms then
    return jsonb_build_object('ok', false, 'error', 'bad_values');
  end if;
  secs := p_duration_ms / 1000.0;
  if p_kg / secs > s.rec_max_kg_per_s or p_distance_m / secs > s.rec_max_speed_mps then
    return jsonb_build_object('ok', false, 'error', 'implausible');
  end if;
  kg_r := round(p_kg, 1);
  -- seed: сегодняшний, либо вчерашний первые 30 минут после полуночи (забег начат до полуночи)
  if p_seed = to_char(today, 'YYYYMMDD')::int then
    seed_day := today;
  elsif p_seed = to_char(today - 1, 'YYYYMMDD')::int
        and now() < (today::timestamp at time zone 'Europe/Kyiv') + interval '30 minutes' then
    seed_day := today - 1;
  else
    return jsonb_build_object('ok', false, 'error', 'bad_seed');
  end if;
  -- два забега одновременно сыграть нельзя
  select max(created_at) into last_at from public.records where device_hash = h;
  if last_at is not null and now() - last_at < greatest(interval '3 seconds', make_interval(secs => p_duration_ms * 0.9 / 1000.0)) then
    return jsonb_build_object('ok', false, 'error', 'too_fast');
  end if;
  select count(*) into n from public.records where device_hash = h and created_at > now() - interval '1 day';
  if n >= 100 then return jsonb_build_object('ok', false, 'error', 'rate_limited'); end if;
  select count(*) into n from (select 1 from public.records where created_at > now() - interval '1 minute' limit 600) q;
  if n >= 600 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  insert into public.records (device_hash, nick, kg, distance_m, duration_ms, day_seed, day)
  values (h, v_nick, kg_r, p_distance_m, p_duration_ms, p_seed, seed_day);
  return jsonb_build_object('ok', true, 'nick', v_nick,
    'rank_day', (select pos from private.board_rows(seed_day, seed_day) where device_hash = h),
    'rank_week', (select pos from private.board_rows(date_trunc('week', seed_day)::date, today) where device_hash = h));
end $$;

create function private.get_leaderboard(p_period text, p_limit int default 20, p_device_id text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := private.kyiv_today(); f date; h text := private.device_hash(p_device_id);
  lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if p_period = 'day' then f := today;
  elsif p_period = 'week' then f := date_trunc('week', today)::date;
  else return jsonb_build_object('ok', false, 'error', 'bad_period'); end if;
  return (
    with b as (select * from private.board_rows(f, today))
    select jsonb_build_object('ok', true, 'period', p_period, 'from', f,
      'seed', to_char(today, 'YYYYMMDD')::int,
      'total', (select count(*) from b),
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('pos', pos, 'nick', nick, 'kg', kg, 'distance_m', distance_m, 'duration_ms', duration_ms) order by pos), '[]'::jsonb) from b where pos <= lim),
      'me', (select jsonb_build_object('pos', pos, 'nick', nick, 'kg', kg, 'distance_m', distance_m, 'duration_ms', duration_ms) from b where device_hash = h)));
end $$;

create function private.log_event(p_type text, p_source text default null, p_medium text default null, p_campaign text default null, p_device_id text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare h text := private.device_hash(p_device_id); n int;
begin
  if p_type is null or p_type !~ '^[a-z][a-z0-9_]{1,31}$' then return jsonb_build_object('ok', false, 'error', 'bad_type'); end if;
  if h is not null then
    select count(*) into n from (select 1 from public.events where device_hash = h and created_at > now() - interval '10 minutes' limit 60) q;
    if n >= 60 then return jsonb_build_object('ok', false, 'error', 'rate_limited'); end if;
  end if;
  select count(*) into n from (select 1 from public.events where created_at > now() - interval '1 minute' limit 1500) q;
  if n >= 1500 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  insert into public.events (device_hash, type, source, medium, campaign) values (
    h, p_type,
    nullif(lower(regexp_replace(left(coalesce(p_source, ''), 64), '[^A-Za-z0-9._:/ -]', '', 'g')), ''),
    nullif(lower(regexp_replace(left(coalesce(p_medium, ''), 64), '[^A-Za-z0-9._:/ -]', '', 'g')), ''),
    nullif(lower(regexp_replace(left(coalesce(p_campaign, ''), 64), '[^A-Za-z0-9._:/ -]', '', 'g')), ''));
  return jsonb_build_object('ok', true);
end $$;

-- ===== публичные обёртки (security invoker) =====
create function public.get_state() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_state() $$;
create function public.get_forecast_stats() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_forecast_stats() $$;
create function public.submit_forecast(p_device_id text, p_weight_kg numeric, p_nick text default null) returns jsonb language sql volatile security invoker set search_path = '' as $$ select private.submit_forecast(p_device_id, p_weight_kg, p_nick) $$;
create function public.get_my_forecast(p_device_id text) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_my_forecast(p_device_id) $$;
create function public.get_finale(p_device_id text default null) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_finale(p_device_id) $$;
create function public.submit_record(p_device_id text, p_nick text, p_kg numeric, p_distance_m int, p_duration_ms int, p_seed int) returns jsonb language sql volatile security invoker set search_path = '' as $$ select private.submit_record(p_device_id, p_nick, p_kg, p_distance_m, p_duration_ms, p_seed) $$;
create function public.get_leaderboard(p_period text, p_limit int default 20, p_device_id text default null) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_leaderboard(p_period, p_limit, p_device_id) $$;
create function public.log_event(p_type text, p_source text default null, p_medium text default null, p_campaign text default null, p_device_id text default null) returns jsonb language sql volatile security invoker set search_path = '' as $$ select private.log_event(p_type, p_source, p_medium, p_campaign, p_device_id) $$;
create function public.check_nick(p_nick text) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.clean_nick(p_nick) $$;

-- Приватные реализации доступны ролям API только через обёртки (схема private наружу не публикуется).
revoke execute on all functions in schema private from public;
grant execute on function
  private.get_state(), private.get_forecast_stats(), private.submit_forecast(text, numeric, text),
  private.get_my_forecast(text), private.get_finale(text), private.submit_record(text, text, numeric, int, int, int),
  private.get_leaderboard(text, int, text), private.log_event(text, text, text, text, text), private.clean_nick(text)
  to anon, authenticated;
