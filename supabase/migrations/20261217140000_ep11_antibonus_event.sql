-- Ефір 11 (145,0 кг, виліт через антибонус) + колективний івент «Народні −5 000 кг у відповідь на антибонус» (17–20.12).
-- ROLLBACK (вручну):
--   delete from public.weigh_ins where episode = 11 and weight_kg = 145.0;
--   drop function if exists public.get_event(), private.get_event();

insert into public.weigh_ins (episode, weight_kg, publish_at)
values (11, 145.0, '2026-12-13T19:45:00+00:00')
on conflict (episode) do update
  set weight_kg = excluded.weight_kg,
      publish_at = excluded.publish_at;

create or replace function private.get_event() returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select
      timestamptz '2026-12-17T00:00:00+02:00' as starts_at,
      timestamptz '2026-12-20T23:59:59+02:00' as ends_at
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
    'goal_kg', 5000,
    'total_kg', coalesce(round(sum(greatest(0, least(500, e.kg))), 1), 0),
    'runs', count(*),
    'players', count(distinct e.visitor),
    'heroes', count(distinct e.visitor) filter (where e.kg >= 45)
  )
  from bounds b
  left join ev e on true
  group by b.starts_at, b.ends_at $$;

create or replace function public.get_event() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.get_event() $$;

revoke execute on function private.get_event() from public;
grant execute on function private.get_event() to anon, authenticated;
