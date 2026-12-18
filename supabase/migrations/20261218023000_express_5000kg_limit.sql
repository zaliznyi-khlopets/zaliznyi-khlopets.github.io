-- Залізний хлопець 2.0: розширення ліміту рекорду Експрес-режиму до 5 000 кг та синхронізація івенту.
-- ROLLBACK (вручну):
--   update public.settings set rec_max_kg = 500, rec_max_kg_per_s = 3.5, rec_max_speed_mps = 75, updated_at = now() where id;
--   alter table public.records drop constraint if exists records_kg_check;
--   alter table public.records add constraint records_kg_check check (kg between 0 and 500);

alter table public.records drop constraint if exists records_kg_check;
alter table public.records add constraint records_kg_check check (kg between 0 and 5000);

update public.settings
set rec_max_kg = 5000,
    rec_max_kg_per_s = 8.0,
    rec_max_speed_mps = 90,
    updated_at = now()
where id;

-- Узгоджуємо верхню межу внеску одного забігу у спільному івенті 50 000 кг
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
    'total_kg', coalesce(round(sum(greatest(0, least(5000, e.kg))), 1), 0),
    'runs', count(*),
    'players', count(distinct e.visitor),
    'heroes', count(distinct e.visitor) filter (where e.kg >= 45)
  )
  from bounds b
  left join ev e on true
  group by b.starts_at, b.ends_at $$;
