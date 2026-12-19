-- Піднімаємо ціль колективного івенту до 500 000 кг (вага цілого 9-вагонного потяга «Тарпан»).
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
    'goal_kg', 500000,
    'total_kg', coalesce(round(sum(greatest(0, least(50000, e.kg))), 1), 0),
    'runs', count(*),
    'players', count(distinct e.visitor),
    'heroes', count(distinct e.visitor) filter (where e.kg >= 45)
  )
  from bounds b
  left join ev e on true
  group by b.starts_at, b.ends_at $$;
