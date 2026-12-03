-- Поддержка бота (функции только для service_role) и pg_cron: недельная сводка + чистка аналитики.
-- ROLLBACK (вручную):
--   select cron.unschedule('weekly-digest'); select cron.unschedule('purge-old-events');
--   drop function if exists public.bot_claim_invite(text, bigint), public.bot_hide_nick(text), public.bot_stats(),
--     private.stats_window(interval), private.weekly_digest();
--   (расширения pg_cron / pg_net можно оставить)

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Одноразовый код -> роль и запись в белый список (атомарно).
create function public.bot_claim_invite(p_code text, p_chat bigint) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare r text;
begin
  update public.bot_invites set used_at = now(), used_by = p_chat
   where code_hash = encode(extensions.digest(btrim(p_code), 'sha256'), 'hex') and used_at is null
   returning role into r;
  if r is null then return null; end if;
  insert into public.bot_chats (chat_id, role) values (p_chat, r) on conflict (chat_id) do nothing;
  return r;
end $$;

-- /del <нік>: прячет рекорды и ник в прогнозе (строки остаются в базе).
create function public.bot_hide_nick(p_nick text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r int; f int;
begin
  update public.records set hidden = true where lower(nick) = lower(btrim(p_nick)) and not hidden;
  get diagnostics r = row_count;
  update public.forecasts set nick_hidden = true where lower(nick) = lower(btrim(p_nick)) and not nick_hidden;
  get diagnostics f = row_count;
  return jsonb_build_object('records', r, 'forecasts', f);
end $$;

create function private.stats_window(p_since interval) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'visits', (select count(*) from public.events where type = 'visit' and created_at > now() - p_since),
    'game_start', (select count(*) from public.events where type = 'game_start' and created_at > now() - p_since),
    'game_finish', (select count(*) from public.events where type = 'game_finish' and created_at > now() - p_since),
    'forecasts', (select count(*) from public.forecasts where created_at > now() - p_since),
    'records', (select count(*) from public.records where created_at > now() - p_since),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', src, 'n', n) order by n desc), '[]'::jsonb)
                from (select coalesce(source, 'direct') src, count(*) n from public.events
                      where type = 'visit' and created_at > now() - p_since group by 1 order by n desc limit 5) q)) $$;

create function public.bot_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'day', private.stats_window(interval '1 day'),
    'week', private.stats_window(interval '7 days'),
    'totals', jsonb_build_object(
      'forecasts', (select count(*) from public.forecasts),
      'records', (select count(*) from public.records where not hidden)),
    'latest', (select jsonb_build_object('episode', episode, 'weight_kg', weight_kg)
               from public.weigh_ins where publish_at <= now() order by episode desc limit 1),
    'finale', (select jsonb_build_object('air_at', finale_air_at, 'result_kg', finale_result_kg,
                 'result_publish_at', finale_result_publish_at, 'forecast_open', private.forecast_open())
               from public.settings where id)) $$;

revoke execute on function public.bot_claim_invite(text, bigint), public.bot_hide_nick(text), public.bot_stats()
  from public, anon, authenticated;

-- Понедельник 10:00 Киев: cron работает в UTC, поэтому запускаем в 07 и 08 UTC, а функция проверяет киевский час.
create function private.weekly_digest() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare k text;
begin
  if extract(hour from now() at time zone 'Europe/Kyiv') <> 10 then return; end if;
  select cron_key into k from public.settings where id;
  perform net.http_post(
    url := 'https://ivdikiopsyhcqkggezid.supabase.co/functions/v1/tg-bot/digest',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := '{}'::jsonb);
end $$;

revoke execute on all functions in schema private from public;

select cron.schedule('weekly-digest', '0 7,8 * * 1', $$select private.weekly_digest()$$);
select cron.schedule('purge-old-events', '30 3 * * *', $$delete from public.events where created_at < now() - interval '120 days'$$);
