-- Очистка передстартових тестових прогнозів (id 3, 4) та закриття статистики голосування до публікації фіналу.
-- Хто як голосує, кількість квитків, медіана та середня вага відкриваються лише коли finale_result_publish_at <= now().
-- ROLLBACK:
--   create or replace function private.get_forecast_stats() returns jsonb
--   language sql stable security definer set search_path = '' as $$
--     select jsonb_build_object(
--       'total', (select count(*) from public.forecasts),
--       'median', (select round(percentile_cont(0.5) within group (order by weight_kg)::numeric, 1) from public.forecasts),
--       'mean', (select round(avg(weight_kg), 1) from public.forecasts),
--       'bin_size', 2,
--       'bins', (select coalesce(jsonb_agg(jsonb_build_array(b, c) order by b), '[]'::jsonb)
--                from (select (floor(weight_kg / 2) * 2)::int b, count(*) c from public.forecasts group by 1) h)) $$;

delete from public.forecasts where id in (3, 4);

create or replace function private.get_forecast_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when exists (
      select 1 from public.settings s
      where s.id and s.finale_result_publish_at is not null and s.finale_result_publish_at <= now()
    ) then jsonb_build_object(
      'result_published', true,
      'total', (select count(*) from public.forecasts),
      'median', (select round(percentile_cont(0.5) within group (order by weight_kg)::numeric, 1) from public.forecasts),
      'mean', (select round(avg(weight_kg), 1) from public.forecasts),
      'bin_size', 2,
      'bins', (select coalesce(jsonb_agg(jsonb_build_array(b, c) order by b), '[]'::jsonb)
               from (select (floor(weight_kg / 2) * 2)::int b, count(*) c from public.forecasts group by 1) h))
    else jsonb_build_object(
      'result_published', false,
      'total', 0,
      'median', null,
      'mean', null,
      'bin_size', 2,
      'bins', '[]'::jsonb)
  end $$;

create or replace function private.submit_forecast(p_device_id text, p_weight_kg numeric, p_nick text default null) returns jsonb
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
    'forecast', jsonb_build_object('weight_kg', w, 'nick', v_nick));
end $$;
