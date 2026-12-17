-- Сума на «Маршруті до фіналу»: банка monobank (donate_state.jar_kop) + донати Donatello (public.donations з op_id 'don_%').
-- mono-jar раз на хвилину оновлює лише s.jar_kop (банку моно), а donatello-webhook лише пише у donations — перетирання більше неможливе.
-- ROLLBACK (вручну):
--   create or replace function private.get_route() returns jsonb
--   language sql stable security definer set search_path = '' as $$
--     with per as (
--       select t.num, t.nick, sum(d.amount_kop) kop, min(d.seat) seat
--       from public.donate_tickets t join public.donations d on d.num = t.num group by t.num, t.nick)
--     select jsonb_build_object('ok', true,
--       'server_time', now(),
--       'total_kop', s.jar_kop,
--       'jar_at', s.jar_at,
--       'linked', s.token_ok,
--       'count', (select count(*) from public.donations),
--       'passengers', (select coalesce(jsonb_agg(jsonb_build_object('nick', p.nick, 'tier', private.donor_tier(p.kop), 'seat', p.seat) order by p.seat), '[]'::jsonb)
--                      from (select * from per where kop >= 5000 order by seat limit 500) p))
--     from public.donate_state s where s.id $$;
--   create or replace function public.bot_jar() returns jsonb
--   language sql stable security definer set search_path = '' as $$
--     select jsonb_build_object('jar_kop', s.jar_kop, 'jar_at', s.jar_at, 'token_ok', s.token_ok, 'synced_at', s.synced_at,
--       'last_error', s.last_error, 'count', (select count(*) from public.donations))
--     from public.donate_state s where s.id $$;

create or replace function private.get_route() returns jsonb
language sql stable security definer set search_path = '' as $$
  with per as (
    select t.num, t.nick, sum(d.amount_kop) kop, min(d.seat) seat
    from public.donate_tickets t join public.donations d on d.num = t.num group by t.num, t.nick)
  select jsonb_build_object('ok', true,
    'server_time', now(),
    'total_kop', s.jar_kop + coalesce((select sum(amount_kop) from public.donations where op_id like 'don_%'), 0),
    'jar_at', s.jar_at,
    'linked', s.token_ok,
    'count', (select count(*) from public.donations),
    'passengers', (select coalesce(jsonb_agg(jsonb_build_object('nick', p.nick, 'tier', private.donor_tier(p.kop), 'seat', p.seat) order by p.seat), '[]'::jsonb)
                   from (select * from per where kop >= 5000 order by seat limit 500) p))
  from public.donate_state s where s.id $$;

create or replace function public.bot_jar() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'jar_kop', s.jar_kop + coalesce((select sum(amount_kop) from public.donations where op_id like 'don_%'), 0),
    'mono_kop', s.jar_kop,
    'donatello_kop', coalesce((select sum(amount_kop) from public.donations where op_id like 'don_%'), 0),
    'jar_at', s.jar_at,
    'token_ok', s.token_ok,
    'synced_at', s.synced_at,
    'last_error', s.last_error,
    'count', (select count(*) from public.donations))
  from public.donate_state s where s.id $$;
