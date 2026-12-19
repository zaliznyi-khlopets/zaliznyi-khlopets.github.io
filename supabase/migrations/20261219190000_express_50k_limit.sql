-- Залізний хлопець 2.0: розширення ліміту рекорду Експрес-режиму до 50 000 кг та синхронізація івенту.
-- ROLLBACK (вручну):
--   update public.settings set rec_max_kg = 5000, rec_max_kg_per_s = 8.0, rec_max_speed_mps = 90, rec_max_duration_ms = 1800000, updated_at = now() where id;
--   alter table public.records drop constraint if exists records_kg_check;
--   alter table public.records add constraint records_kg_check check (kg between 0 and 5000);

alter table public.records drop constraint if exists records_kg_check;
alter table public.records alter column kg type numeric(8,1);
alter table public.records add constraint records_kg_check check (kg between 0 and 50000);

alter table public.records drop constraint if exists records_distance_m_check;
alter table public.records add constraint records_distance_m_check check (distance_m between 0 and 500000);

alter table public.records drop constraint if exists records_duration_ms_check;
alter table public.records add constraint records_duration_ms_check check (duration_ms between 1000 and 7200000);

alter table public.settings alter column rec_max_kg type numeric(8,1);
update public.settings
set rec_max_kg = 50000,
    rec_max_kg_per_s = 15.0,
    rec_max_speed_mps = 120,
    rec_max_duration_ms = 7200000,
    updated_at = now()
where id;

create or replace function private.submit_record(p_device_id text, p_nick text, p_kg numeric, p_distance_m int, p_duration_ms int, p_seed int) returns jsonb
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
     or p_kg < 0 or p_kg > s.rec_max_kg or p_distance_m < 0 or p_distance_m > 500000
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

create or replace function private.get_event()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select
      timestamptz '2026-12-17T00:00:00+02:00' as starts_at,
      timestamptz '2026-12-21T23:59:59+02:00' as ends_at
  ),
  ev as (
    select a.visitor, coalesce((a.props->>'kg')::numeric, 0) as kg
    from public.analytics_events a, bounds b
    where a.name = 'run_end'
      and a.created_at between b.starts_at and b.ends_at
  )
  select jsonb_build_object(
    'ok', true,
    'id', 'antibonus_ep11',
    'active', now() between b.starts_at and b.ends_at,
    'starts_at', b.starts_at,
    'ends_at', b.ends_at,
    'server_time', now(),
    'goal_kg', 50000,
    'total_kg', coalesce(round(sum(greatest(0, least(50000, e.kg))), 1), 0),
    'runs', count(*),
    'players', count(distinct e.visitor),
    'heroes', count(distinct e.visitor) filter (where e.kg >= 45)
  )
  from bounds b
  left join ev e on true
  group by b.starts_at, b.ends_at $$;
