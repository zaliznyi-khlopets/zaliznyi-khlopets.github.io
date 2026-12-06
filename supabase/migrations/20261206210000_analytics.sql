-- Власна аналітика: без cookies, без персональних даних. Подія = ім'я зі білого списку + дрібні props.
-- visitor зберігається лише як sha256 із перцем (як device_hash), session — випадковий id вкладки.
-- Запис тільки через public.track_events (rate limit на visitor), читання тільки агрегатами для бота (public.bot_analytics).
-- Стара таблиця events / log_event лишається як є (нею більше ніхто не пише).
-- ROLLBACK:
--   select cron.unschedule('purge-old-analytics');
--   drop function if exists public.track_events(text, text, text, jsonb), public.bot_analytics();
--   drop function if exists private.track_events(text, text, text, jsonb), private.analytics_window(timestamptz);
--   drop table if exists public.analytics_events;

create table public.analytics_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  visitor text not null,
  session text not null check (session ~ '^[A-Za-z0-9_-]{8,40}$'),
  name text not null check (name ~ '^[a-z][a-z0-9_]{1,31}$'),
  props jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and octet_length(props::text) <= 600),
  source text not null default 'other' check (source in ('instagram', 'tiktok', 'telegram', 'other'))
);
create index analytics_events_created_idx on public.analytics_events (created_at);
create index analytics_events_name_idx on public.analytics_events (name, created_at);
create index analytics_events_visitor_idx on public.analytics_events (visitor, created_at);

alter table public.analytics_events enable row level security;
revoke all on public.analytics_events from anon, authenticated;
create policy no_direct_access on public.analytics_events for all to anon, authenticated using (false) with check (false);

-- ===== запис: пачка до 25 подій =====
-- p_events: [{"n": "section_view", "p": {"s": "game"}}, ...]. Невідомі назви мовчки пропускаються,
-- props чистяться: до 8 ключів [a-z][a-z0-9_]{0,15}, значення лише рядок (до 40 символів) / число / boolean.
create function private.track_events(p_visitor text, p_session text, p_source text, p_events jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  names constant text[] := array[
    'page_open', 'section_view', 'cta_click', 'social_click', 'forecast_submit',
    'game_nogl', 'game_start', 'cutscene_view', 'cutscene_skip', 'run_end', 'result_shown', 'run_again', 'share',
    'avenue_click', 'train_click', 'ticket_code', 'jar_open', 'ticket_issued', 'ticket_share'];
  h text; src text; n int; saved int := 0; e jsonb; nm text; cleaned jsonb; k text; val jsonb; kept int; pepper text;
begin
  if p_visitor is null or p_visitor !~ '^[A-Za-z0-9_-]{8,64}$' then return jsonb_build_object('ok', false, 'error', 'bad_visitor'); end if;
  if p_session is null or p_session !~ '^[A-Za-z0-9_-]{8,40}$' then return jsonb_build_object('ok', false, 'error', 'bad_session'); end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then return jsonb_build_object('ok', false, 'error', 'bad_events'); end if;
  src := case when p_source in ('instagram', 'tiktok', 'telegram') then p_source else 'other' end;
  select s.pepper into pepper from public.settings s where s.id;
  h := encode(extensions.digest(pepper || ':a:' || p_visitor, 'sha256'), 'hex');

  select count(*) into n from (select 1 from public.analytics_events where visitor = h and created_at > now() - interval '10 minutes' limit 300) q;
  if n >= 300 then return jsonb_build_object('ok', false, 'error', 'rate_limited'); end if;
  select count(*) into n from (select 1 from public.analytics_events where created_at > now() - interval '1 minute' limit 3000) q;
  if n >= 3000 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  for e in select x from jsonb_array_elements(p_events) x limit 25 loop
    continue when jsonb_typeof(e) <> 'object';
    nm := e->>'n';
    continue when nm is null or not (nm = any (names));
    cleaned := '{}'::jsonb; kept := 0;
    if jsonb_typeof(e->'p') = 'object' then
      for k, val in select key, value from jsonb_each(e->'p') loop
        exit when kept >= 8;
        continue when k !~ '^[a-z][a-z0-9_]{0,15}$' or jsonb_typeof(val) not in ('string', 'number', 'boolean');
        if jsonb_typeof(val) = 'string' then val := to_jsonb(left(val #>> '{}', 40)); end if;
        cleaned := cleaned || jsonb_build_object(k, val);
        kept := kept + 1;
      end loop;
    end if;
    insert into public.analytics_events (visitor, session, name, props, source) values (h, p_session, nm, cleaned, src);
    saved := saved + 1;
  end loop;
  return jsonb_build_object('ok', true, 'saved', saved);
end $$;

create function public.track_events(p_visitor text, p_session text, p_source text, p_events jsonb) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select private.track_events(p_visitor, p_session, p_source, p_events) $$;

revoke execute on function private.track_events(text, text, text, jsonb) from public;
grant execute on function private.track_events(text, text, text, jsonb) to anon, authenticated;

-- ===== читання: тільки агрегати =====
-- Воронка строга: кожен крок рахує лише тих, хто пройшов попередній (тому % від попереднього ≤ 100).
-- Повернення: D1 / D7 = частка когорти (перший день у вікні, за Києвом), яка була й рівно через 1 / 7 днів.
create function private.analytics_window(p_from timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  with ev as (
    select visitor, name, props, source, id, created_at from public.analytics_events where p_from is null or created_at >= p_from
  ),
  vis as (select distinct visitor from ev),
  f1 as (select distinct visitor from ev where name = 'page_open'),
  f2 as (select distinct e.visitor from ev e join f1 using (visitor)
         where (e.name = 'section_view' and e.props->>'s' = 'game') or (e.name = 'page_open' and e.props->>'p' = 'game')),
  f3 as (select distinct e.visitor from ev e join f2 using (visitor) where e.name = 'game_start'),
  f4 as (select distinct e.visitor from ev e join f3 using (visitor) where e.name = 'result_shown'),
  f5 as (select distinct e.visitor from ev e join f4 using (visitor) where e.name = 'train_click'),
  f6 as (select distinct e.visitor from ev e join f5 using (visitor) where e.name = 'ticket_issued'),
  first_src as (select distinct on (visitor) visitor, source from ev order by visitor, id),
  first_day as (select visitor, (min(created_at) at time zone 'Europe/Kyiv')::date d0 from public.analytics_events group by visitor),
  act as (select distinct visitor, (created_at at time zone 'Europe/Kyiv')::date d from public.analytics_events),
  today as (select (now() at time zone 'Europe/Kyiv')::date d),
  cohort as (
    select c.visitor, c.d0 from first_day c
    where p_from is null or c.d0 >= (p_from at time zone 'Europe/Kyiv')::date
  )
  select jsonb_build_object(
    'visitors', (select count(*) from vis),
    'funnel', jsonb_build_array(
      jsonb_build_object('k', 'open', 'n', (select count(*) from f1)),
      jsonb_build_object('k', 'game_section', 'n', (select count(*) from f2)),
      jsonb_build_object('k', 'game_start', 'n', (select count(*) from f3)),
      jsonb_build_object('k', 'result', 'n', (select count(*) from f4)),
      jsonb_build_object('k', 'train_click', 'n', (select count(*) from f5)),
      jsonb_build_object('k', 'ticket', 'n', (select count(*) from f6))),
    'sources', jsonb_build_object(
      'instagram', (select count(*) from first_src where source = 'instagram'),
      'tiktok', (select count(*) from first_src where source = 'tiktok'),
      'telegram', (select count(*) from first_src where source = 'telegram'),
      'other', (select count(*) from first_src where source = 'other')),
    'd1', jsonb_build_object(
      'of', (select count(*) from cohort c, today t where c.d0 <= t.d - 1),
      'back', (select count(*) from cohort c, today t where c.d0 <= t.d - 1
                 and exists (select 1 from act a where a.visitor = c.visitor and a.d = c.d0 + 1))),
    'd7', jsonb_build_object(
      'of', (select count(*) from cohort c, today t where c.d0 <= t.d - 7),
      'back', (select count(*) from cohort c, today t where c.d0 <= t.d - 7
                 and exists (select 1 from act a where a.visitor = c.visitor and a.d = c.d0 + 7))),
    'avenue', jsonb_build_object(
      'seen', (select count(distinct visitor) from ev where name = 'section_view' and props->>'s' = 'avenue'),
      'clicks', (select count(*) from ev where name = 'avenue_click'),
      'visitors', (select count(distinct visitor) from ev where name = 'avenue_click')),
    'extra', jsonb_build_object(
      'forecasts', (select count(distinct visitor) from ev where name = 'forecast_submit'),
      'shares', (select count(distinct visitor) from ev where name = 'share'),
      'train_clicks', (select count(distinct visitor) from ev where name = 'train_click')))
$$;

create function public.bot_analytics() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'today', private.analytics_window(date_trunc('day', now() at time zone 'Europe/Kyiv') at time zone 'Europe/Kyiv'),
    'week', private.analytics_window(now() - interval '7 days'),
    'all', private.analytics_window(null))
$$;

revoke execute on function private.analytics_window(timestamptz) from public, anon, authenticated;
revoke execute on function public.bot_analytics() from public, anon, authenticated;

select cron.schedule('purge-old-analytics', '40 3 * * *', $$delete from public.analytics_events where created_at < now() - interval '400 days'$$);
