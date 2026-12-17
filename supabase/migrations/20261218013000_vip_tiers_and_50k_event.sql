-- VIP-рівні донатерів (500 / 1000 / 2000 ₴), авто-посадка прямих донатів Donatello за ніком і ціль івенту 50 000 кг («вага цілого вагона»).
-- ROLLBACK (вручну):
--   повернути private.donor_tier (< 500/1000/2000), private.get_leaderboard, public.mono_ingest, private.get_event (5000) з попередніх міграцій;
--   drop function if exists public.get_my_donor_tier(text), private.get_my_donor_tier(text), private.device_tiers().

create or replace function private.donor_tier(p_kop numeric) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kop >= 200000 then 'legend'
    when p_kop >= 100000 then 'vip'
    when p_kop >= 50000 then 'gold'
    when p_kop >= 20000 then 'wagon'
    when p_kop >= 5000 then 'honor'
  end $$;

create or replace function private.device_tiers() returns table (device_hash text, tier text, kop numeric)
language sql stable security definer set search_path = '' as $$
  with per as (
    select t.device_hash, t.num, sum(d.amount_kop) kop
    from public.donate_tickets t join public.donations d on d.num = t.num
    group by t.device_hash, t.num
    having sum(d.amount_kop) >= 5000
  )
  select p.device_hash, private.donor_tier(max(p.kop)) tier, max(p.kop) kop
  from per p
  group by p.device_hash $$;

create or replace function private.get_leaderboard(p_period text, p_limit int default 20, p_device_id text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := private.kyiv_today(); f date; h text := private.device_hash(p_device_id);
  lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if p_period = 'day' then f := today;
  elsif p_period = 'week' then f := date_trunc('week', today)::date;
  else return jsonb_build_object('ok', false, 'error', 'bad_period'); end if;
  return (
    with dt as (select device_hash, tier from private.device_tiers()),
    b as (
      select r.*, (dt.tier is not null) honor, dt.tier
      from private.board_rows(f, today) r
      left join dt on dt.device_hash = r.device_hash
    )
    select jsonb_build_object('ok', true, 'period', p_period, 'from', f,
      'seed', to_char(today, 'YYYYMMDD')::int,
      'total', (select count(*) from b),
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('pos', pos, 'nick', nick, 'kg', kg, 'distance_m', distance_m, 'duration_ms', duration_ms, 'honor', honor, 'tier', tier) order by pos), '[]'::jsonb) from b where pos <= lim),
      'me', (select jsonb_build_object('pos', pos, 'nick', nick, 'kg', kg, 'distance_m', distance_m, 'duration_ms', duration_ms, 'honor', honor, 'tier', tier) from b where device_hash = h)));
end $$;

create or replace function private.get_my_donor_tier(p_device_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare h text := private.device_hash(p_device_id);
  v_kop bigint := 0; v_nick text := null; v_tier text := null;
begin
  if h is null then return jsonb_build_object('ok', true, 'tier', null, 'kop', 0, 'nick', null); end if;
  select q.kop, q.nick, private.donor_tier(q.kop) into v_kop, v_nick, v_tier
  from (
    select t.num, t.nick, coalesce(sum(d.amount_kop), 0)::bigint kop
    from public.donate_tickets t
    join public.donations d on d.num = t.num
    where t.device_hash = h
    group by t.num, t.nick
    order by sum(d.amount_kop) desc
    limit 1
  ) q;
  return jsonb_build_object('ok', true, 'tier', v_tier, 'kop', coalesce(v_kop, 0), 'nick', v_nick);
end $$;

create or replace function public.get_my_donor_tier(p_device_id text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.get_my_donor_tier(p_device_id) $$;

revoke execute on function private.device_tiers(), private.get_my_donor_tier(text) from public;
grant execute on function private.get_my_donor_tier(text) to anon, authenticated;

-- Авто-посадка прямих донатів Donatello без коду ЗХ-…, якщо передано неанонімний нік (від 50 ₴).
create or replace function public.mono_ingest(p_ops jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare o jsonb; v_num text; v_nick text; c jsonb; tries int; added int := 0; matched int := 0;
begin
  lock table public.donations in share row exclusive mode;
  for o in select * from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    if exists (select 1 from public.donations where op_id = o->>'op_id') then continue; end if;
    v_num := null;
    if coalesce(o->>'num', '') <> '' then
      select num into v_num from public.donate_tickets where num = o->>'num';
    end if;

    if v_num is null and (o->>'amount_kop')::bigint >= 5000 and nullif(btrim(coalesce(o->>'nick', '')), '') is not null then
      c := private.clean_nick(o->>'nick');
      if not (c ? 'error') then
        v_nick := c->>'nick';
        if lower(v_nick) not in ('анонім', 'аноним', 'anon', 'anonymous', 'гість', 'гость', 'guest') then
          select num into v_num from public.donate_tickets
           where device_hash = 'don:' || lower(v_nick)
           order by created_at desc limit 1;
          if v_num is null then
            tries := 0;
            loop
              tries := tries + 1;
              v_num := (10000 + floor(random() * 90000))::int::text;
              begin
                insert into public.donate_tickets (num, device_hash, nick)
                values (v_num, 'don:' || lower(v_nick), v_nick);
                exit;
              exception when unique_violation then
                if tries > 30 then v_num := null; exit; end if;
              end;
            end loop;
          end if;
        end if;
      end if;
    end if;

    insert into public.donations (op_id, num, amount_kop, balance_kop, at, seat, station)
    values (o->>'op_id', v_num, (o->>'amount_kop')::bigint, (o->>'balance_kop')::bigint, (o->>'at')::timestamptz,
            coalesce((select max(seat) from public.donations), 0) + 1, o->>'station');
    added := added + 1;
    if v_num is not null then matched := matched + 1; end if;
  end loop;
  return jsonb_build_object('added', added, 'matched', matched);
end $$;

revoke execute on function public.mono_ingest(jsonb) from public, anon, authenticated;

create or replace function private.get_event() returns jsonb
language sql stable security definer set search_path = '' as $$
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
    'total_kg', coalesce(round(sum(greatest(0, least(500, e.kg))), 1), 0),
    'runs', count(*),
    'players', count(distinct e.visitor),
    'heroes', count(distinct e.visitor) filter (where e.kg >= 45)
  )
  from bounds b
  left join ev e on true
  group by b.starts_at, b.ends_at $$;
