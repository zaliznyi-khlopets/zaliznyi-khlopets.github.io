-- Додаємо джерело threads у веб-аналітику та топ-5 utm_campaign у звіт /stats.
-- ROLLBACK:
--   alter table public.analytics_events drop constraint if exists analytics_events_source_check;
--   alter table public.analytics_events add constraint analytics_events_source_check check (source in ('instagram', 'tiktok', 'telegram', 'other'));
--   -- відновити private.track_events та private.analytics_window з 20261206210000_analytics.sql

alter table public.analytics_events drop constraint if exists analytics_events_source_check;
alter table public.analytics_events add constraint analytics_events_source_check
  check (source in ('instagram', 'threads', 'tiktok', 'telegram', 'other'));

create or replace function private.track_events(p_visitor text, p_session text, p_source text, p_events jsonb) returns jsonb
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
  src := case when p_source in ('instagram', 'threads', 'tiktok', 'telegram') then p_source else 'other' end;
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

revoke execute on function private.track_events(text, text, text, jsonb) from public;
grant execute on function private.track_events(text, text, text, jsonb) to anon, authenticated;

create or replace function private.analytics_window(p_from timestamptz) returns jsonb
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
  ),
  top_campaigns as (
    select props->>'utm_c' as c, count(distinct visitor) as n
    from ev
    where name = 'page_open' and nullif(props->>'utm_c', '') is not null
    group by 1
    order by n desc, c asc
    limit 5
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
      'threads', (select count(*) from first_src where source = 'threads'),
      'tiktok', (select count(*) from first_src where source = 'tiktok'),
      'telegram', (select count(*) from first_src where source = 'telegram'),
      'other', (select count(*) from first_src where source = 'other')),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('c', c, 'n', n) order by n desc, c asc) from top_campaigns), '[]'::jsonb),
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

revoke execute on function private.analytics_window(timestamptz) from public, anon, authenticated;
