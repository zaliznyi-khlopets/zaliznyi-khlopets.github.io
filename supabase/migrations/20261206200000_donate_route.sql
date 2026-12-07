-- «Маршрут до фіналу» і «Квиток на потяг»: коди-квитки донатерів, донати з виписки банки monobank, стан банки.
-- Персональні дані — лише нік. Імен відправників і повних коментарів з виписки не зберігаємо: тільки код, суму, час, id операції.
-- Доступ анонімам — лише через RPC (get_route, create_ticket, get_ticket). Пише в таблиці тільки service_role (Edge Function mono-jar).
-- Пороги рівнів (50 ₴ / 200 ₴) дублюються в supabase/functions/_shared/donate-route.js (TIERS) — міняти разом.
-- ROLLBACK (вручну):
--   select cron.unschedule('mono-jar');
--   drop function if exists public.get_route(), public.create_ticket(text, text), public.get_ticket(text, text),
--     public.mono_ingest(jsonb), public.bot_donors(), public.bot_jar(),
--     private.get_route(), private.create_ticket(text, text), private.get_ticket(text, text),
--     private.donor_tier(numeric), private.honor_devices(), private.mono_tick();
--   drop table if exists public.donations, public.donate_tickets, public.donate_state;
--   і повернути private.get_leaderboard з 20261203003221_public_rpc.sql (без поля honor).

-- Стан банки: одна строка.
create table public.donate_state (
  id boolean primary key default true check (id),
  jar_kop bigint not null default 0 check (jar_kop >= 0),   -- сума в банці, копійки
  jar_at timestamptz,                                       -- коли востаннє прочитали суму
  account_id text,                                          -- id банки з /personal/client-info (кеш)
  token_ok boolean not null default false,                  -- MONO_TOKEN заданий і працює: донати прив'язуються до квитків
  synced_at timestamptz,                                    -- остання успішна виписка
  stmt_from timestamptz,                                    -- з якого моменту читати виписку наступного разу
  last_error text check (char_length(last_error) <= 200),
  updated_at timestamptz not null default now()
);
insert into public.donate_state (id) values (true);

-- Квиток-код «ЗХ-<num>»: видається до оплати, чекає донату з цим кодом у коментарі.
create table public.donate_tickets (
  num text primary key check (num ~ '^[0-9]{4,6}$'),
  device_hash text not null,
  nick text not null check (char_length(nick) between 1 and 20),
  created_at timestamptz not null default now()
);
create index donate_tickets_device_idx on public.donate_tickets (device_hash, created_at desc);
create index donate_tickets_created_idx on public.donate_tickets (created_at);

-- Донати з виписки. num = null — донат без коду (у загальну суму, анонімно).
create table public.donations (
  id bigint generated always as identity primary key,
  op_id text not null unique check (char_length(op_id) <= 64),     -- id операції з виписки
  num text references public.donate_tickets (num),
  amount_kop bigint not null check (amount_kop > 0),
  balance_kop bigint,                                              -- баланс банки після операції
  at timestamptz not null,
  seat int not null unique check (seat > 0),                       -- порядковий номер донату («47-й пасажир»)
  station text not null check (station ~ '^[a-z]{2,16}$'),          -- станція маршруту на момент донату
  created_at timestamptz not null default now()
);
create index donations_num_idx on public.donations (num) where num is not null;

alter table public.donate_state enable row level security;
alter table public.donate_tickets enable row level security;
alter table public.donations enable row level security;
revoke all on public.donate_state, public.donate_tickets, public.donations from anon, authenticated;
create policy no_direct_access on public.donate_state for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on public.donate_tickets for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on public.donations for all to anon, authenticated using (false) with check (false);

-- Рівень за сумою донатів по коду (публічно показуємо рівень, не суму).
create function private.donor_tier(p_kop numeric) returns text
language sql immutable set search_path = '' as $$
  select case when p_kop >= 20000 then 'wagon' when p_kop >= 5000 then 'honor' end $$;

-- Пристрої «Почесних пасажирів» (від 50 ₴): для значка в таблиці рекордів.
create function private.honor_devices() returns table (device_hash text)
language sql stable security definer set search_path = '' as $$
  select t.device_hash from public.donate_tickets t join public.donations d on d.num = t.num
  group by t.num, t.device_hash having sum(d.amount_kop) >= 5000 $$;

-- Стан маршруту: сума, пасажири (нік + рівень + місце), чи прив'язані донати.
create function private.get_route() returns jsonb
language sql stable security definer set search_path = '' as $$
  with per as (
    select t.num, t.nick, sum(d.amount_kop) kop, min(d.seat) seat
    from public.donate_tickets t join public.donations d on d.num = t.num group by t.num, t.nick)
  select jsonb_build_object('ok', true,
    'server_time', now(),
    'total_kop', s.jar_kop,
    'jar_at', s.jar_at,
    'linked', s.token_ok,
    'count', (select count(*) from public.donations),
    'passengers', (select coalesce(jsonb_agg(jsonb_build_object('nick', p.nick, 'tier', private.donor_tier(p.kop), 'seat', p.seat) order by p.seat), '[]'::jsonb)
                   from (select * from per where kop >= 5000 order by seat limit 500) p))
  from public.donate_state s where s.id $$;

-- Видати код. Той самий нік з того ж телефона, поки донату нема, — той самий код.
create function private.create_ticket(p_device_id text, p_nick text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare h text := private.device_hash(p_device_id); c jsonb; v_nick text; v_num text; n int; tries int := 0;
begin
  if h is null then return jsonb_build_object('ok', false, 'error', 'bad_device'); end if;
  c := private.clean_nick(p_nick);
  if c ? 'error' then return jsonb_build_object('ok', false, 'error', c->>'error'); end if;
  v_nick := c->>'nick';
  select t.num into v_num from public.donate_tickets t
   where t.device_hash = h and lower(t.nick) = lower(v_nick)
     and not exists (select 1 from public.donations d where d.num = t.num)
   order by t.created_at desc limit 1;
  if v_num is not null then return jsonb_build_object('ok', true, 'code', 'ЗХ-' || v_num, 'nick', v_nick); end if;
  select count(*) into n from public.donate_tickets where device_hash = h and created_at > now() - interval '1 day';
  if n >= 10 then return jsonb_build_object('ok', false, 'error', 'rate_limited'); end if;
  select count(*) into n from (select 1 from public.donate_tickets where created_at > now() - interval '1 minute' limit 200) q;
  if n >= 200 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  loop
    tries := tries + 1;
    -- 4 цифри, поки є вільні; далі 5
    v_num := case when tries <= 12 then (1000 + floor(random() * 9000))::int::text else (10000 + floor(random() * 90000))::int::text end;
    begin
      insert into public.donate_tickets (num, device_hash, nick) values (v_num, h, v_nick);
      exit;
    exception when unique_violation then
      if tries > 40 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'code', 'ЗХ-' || v_num, 'nick', v_nick);
end $$;

-- Квиток за кодом (тільки з телефона, що його отримав): чекає / замало для квитка / сів у потяг.
create function private.get_ticket(p_device_id text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare h text := private.device_hash(p_device_id); v_num text := substring(coalesce(p_code, '') from '([0-9]{4,6})');
  t public.donate_tickets; kop bigint; first public.donations; linked boolean;
begin
  if h is null then return jsonb_build_object('ok', false, 'error', 'bad_device'); end if;
  select * into t from public.donate_tickets where num = v_num and device_hash = h;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select token_ok into linked from public.donate_state where id;
  select sum(amount_kop) into kop from public.donations where num = t.num;
  select * into first from public.donations where num = t.num order by seat limit 1;
  return jsonb_build_object('ok', true, 'code', 'ЗХ-' || t.num, 'nick', t.nick, 'linked', linked,
    'status', case when kop is null then 'waiting' when kop < 5000 then 'small' else 'boarded' end,
    'tier', private.donor_tier(coalesce(kop, 0)),
    'seat', first.seat, 'station', first.station, 'at', first.at);
end $$;

-- Таблиця рекордів: + honor (значок «Почесний пасажир» біля ніку).
create or replace function private.get_leaderboard(p_period text, p_limit int default 20, p_device_id text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := private.kyiv_today(); f date; h text := private.device_hash(p_device_id);
  lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if p_period = 'day' then f := today;
  elsif p_period = 'week' then f := date_trunc('week', today)::date;
  else return jsonb_build_object('ok', false, 'error', 'bad_period'); end if;
  return (
    with hd as (select device_hash from private.honor_devices()),
    b as (select r.*, r.device_hash in (select device_hash from hd) honor from private.board_rows(f, today) r)
    select jsonb_build_object('ok', true, 'period', p_period, 'from', f,
      'seed', to_char(today, 'YYYYMMDD')::int,
      'total', (select count(*) from b),
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('pos', pos, 'nick', nick, 'kg', kg, 'distance_m', distance_m, 'duration_ms', duration_ms, 'honor', honor) order by pos), '[]'::jsonb) from b where pos <= lim),
      'me', (select jsonb_build_object('pos', pos, 'nick', nick, 'kg', kg, 'distance_m', distance_m, 'duration_ms', duration_ms, 'honor', honor) from b where device_hash = h)));
end $$;

-- Запис донатів з виписки (зове Edge Function mono-jar з service_role). Повтори операцій ігноруються.
-- p_ops: [{ op_id, amount_kop, balance_kop, at, num|null, station }] у порядку часу.
create function public.mono_ingest(p_ops jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare o jsonb; v_num text; added int := 0; matched int := 0;
begin
  lock table public.donations in share row exclusive mode; -- місця видаються строго по черзі
  for o in select * from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    if exists (select 1 from public.donations where op_id = o->>'op_id') then continue; end if;
    select num into v_num from public.donate_tickets where num = o->>'num';
    insert into public.donations (op_id, num, amount_kop, balance_kop, at, seat, station)
    values (o->>'op_id', v_num, (o->>'amount_kop')::bigint, (o->>'balance_kop')::bigint, (o->>'at')::timestamptz,
            coalesce((select max(seat) from public.donations), 0) + 1, o->>'station');
    added := added + 1;
    if v_num is not null then matched := matched + 1; end if;
  end loop;
  return jsonb_build_object('added', added, 'matched', matched);
end $$;

-- Бот: донатери з точними сумами (тільки власник; перевірку ролі робить бот).
create function public.bot_donors() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'donors', (select coalesce(jsonb_agg(x order by (x->>'seat')::int), '[]'::jsonb) from (
       select jsonb_build_object('code', 'ЗХ-' || t.num, 'nick', t.nick, 'kop', sum(d.amount_kop), 'n', count(*), 'seat', min(d.seat)) x
       from public.donate_tickets t join public.donations d on d.num = t.num group by t.num, t.nick) q),
    'anon', (select jsonb_build_object('n', count(*), 'kop', coalesce(sum(amount_kop), 0)) from public.donations where num is null),
    'waiting', (select count(*) from public.donate_tickets t where not exists (select 1 from public.donations d where d.num = t.num))) $$;

create function public.bot_jar() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('jar_kop', s.jar_kop, 'jar_at', s.jar_at, 'token_ok', s.token_ok, 'synced_at', s.synced_at,
    'last_error', s.last_error, 'count', (select count(*) from public.donations))
  from public.donate_state s where s.id $$;

revoke execute on function public.mono_ingest(jsonb), public.bot_donors(), public.bot_jar() from public, anon, authenticated;

-- Публічні обгортки (як у public_rpc: логіка в private, definer).
create function public.get_route() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_route() $$;
create function public.create_ticket(p_device_id text, p_nick text) returns jsonb language sql volatile security invoker set search_path = '' as $$ select private.create_ticket(p_device_id, p_nick) $$;
create function public.get_ticket(p_device_id text, p_code text) returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_ticket(p_device_id, p_code) $$;

revoke execute on all functions in schema private from public;
grant execute on function
  private.get_state(), private.get_forecast_stats(), private.submit_forecast(text, numeric, text),
  private.get_my_forecast(text), private.get_finale(text), private.submit_record(text, text, numeric, int, int, int),
  private.get_leaderboard(text, int, text), private.log_event(text, text, text, text, text), private.clean_nick(text),
  private.get_route(), private.create_ticket(text, text), private.get_ticket(text, text)
  to anon, authenticated;

-- Раз на хвилину: Edge Function mono-jar читає суму банки (публічно) і, якщо є MONO_TOKEN, виписку (ліміт monobank — 1 запит/60 с).
create function private.mono_tick() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare k text;
begin
  select cron_key into k from public.settings where id;
  perform net.http_post(
    url := 'https://ivdikiopsyhcqkggezid.supabase.co/functions/v1/mono-jar',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := '{}'::jsonb, timeout_milliseconds := 20000);
end $$;
revoke execute on function private.mono_tick() from public;

select cron.schedule('mono-jar', '* * * * *', $$select private.mono_tick()$$);
