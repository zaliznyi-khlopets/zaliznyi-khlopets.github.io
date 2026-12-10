-- Захист прогнозу від накруток і повторних голосувань (під розіграш сюрпризу після фіналу 3 січня):
-- 1) device_hash — 1 прогноз на пристрій (вже було);
-- 2) forecasts_nick_norm_uniq — унікальний нормалізований @нік (без регістру і ведучого @);
-- 3) client_hash = sha256(pepper + ip + user-agent) — блокує повтор у режимі інкогніто з того самого телефона (24 год);
-- 4) ip_hash = sha256(pepper + ip) — макс. 3 прогнози на мережу за годину і 5 за добу (сім'я на одному Wi-Fi пройде, спам — ні),
--    плюс не більше 1 анонімного прогнозу без ніку з однієї мережі за добу.
-- Сирі IP та User-Agent не зберігаються, лише незворотні sha256-хеші з перцем.
-- ROLLBACK:
--   drop index if exists public.forecasts_nick_norm_uniq, public.forecasts_ip_created_idx, public.forecasts_client_created_idx;
--   alter table public.forecasts drop column if exists ip_hash, drop column if exists client_hash;
--   drop function if exists private.req_hashes();

alter table public.forecasts
  add column if not exists ip_hash text,
  add column if not exists client_hash text;

create unique index if not exists forecasts_nick_norm_uniq
  on public.forecasts (lower(ltrim(nick, '@')))
  where nick is not null;

create index if not exists forecasts_ip_created_idx
  on public.forecasts (ip_hash, created_at desc)
  where ip_hash is not null;

create index if not exists forecasts_client_created_idx
  on public.forecasts (client_hash, created_at desc)
  where client_hash is not null;

create or replace function private.req_hashes()
returns table (ip_hash text, client_hash text)
language plpgsql stable security definer set search_path = '' as $$
declare
  raw text;
  hdr jsonb;
  ip text;
  ua text;
  pepper text;
begin
  raw := current_setting('request.headers', true);
  if raw is null or btrim(raw) = '' then
    return query select null::text, null::text;
    return;
  end if;
  begin
    hdr := raw::jsonb;
  exception when others then
    return query select null::text, null::text;
    return;
  end;
  ip := nullif(btrim(coalesce(
    hdr->>'cf-connecting-ip',
    split_part(coalesce(hdr->>'x-forwarded-for', ''), ',', 1),
    hdr->>'x-real-ip'
  )), '');
  if ip is null then
    return query select null::text, null::text;
    return;
  end if;
  ua := left(coalesce(hdr->>'user-agent', ''), 256);
  select s.pepper into pepper from public.settings s where s.id;
  return query select
    encode(extensions.digest(pepper || ':ip:' || ip, 'sha256'), 'hex'),
    encode(extensions.digest(pepper || ':ua:' || ip || '|' || ua, 'sha256'), 'hex');
end $$;

revoke execute on function private.req_hashes() from public;

create or replace function private.submit_forecast(p_device_id text, p_weight_kg numeric, p_nick text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  h text := private.device_hash(p_device_id);
  v_nick text;
  v_nick_norm text;
  c jsonb;
  w numeric;
  existing public.forecasts;
  recent int;
  v_ip text;
  v_client text;
  ip_hour int;
  ip_day int;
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
    v_nick_norm := lower(ltrim(v_nick, '@'));
    if v_nick_norm = '' then return jsonb_build_object('ok', false, 'error', 'nick_chars'); end if;
  end if;

  -- 1. Точний повтор із того самого пристрою (повертаємо його власний квиток)
  select * into existing from public.forecasts where device_hash = h;
  if found then
    return jsonb_build_object('ok', false, 'error', 'already_submitted',
      'forecast', jsonb_build_object('weight_kg', existing.weight_kg, 'nick', case when existing.nick_hidden then null else existing.nick end));
  end if;

  -- 2. Повтор того самого @ніку з іншого пристрою чи вкладки інкогніто
  if v_nick_norm is not null and exists (
    select 1 from public.forecasts
    where nick is not null and lower(ltrim(nick, '@')) = v_nick_norm
  ) then
    return jsonb_build_object('ok', false, 'error', 'nick_taken');
  end if;

  -- 3. Серверні хеші мережі й браузера (інкогніто на тому самому телефоні + ліміт на мережу)
  select rh.ip_hash, rh.client_hash into v_ip, v_client from private.req_hashes() rh;

  if v_client is not null and exists (
    select 1 from public.forecasts
    where client_hash = v_client and created_at > now() - interval '24 hours'
  ) then
    return jsonb_build_object('ok', false, 'error', 'already_voted');
  end if;

  if v_ip is not null then
    if v_nick is null and exists (
      select 1 from public.forecasts
      where ip_hash = v_ip and nick is null and created_at > now() - interval '24 hours'
    ) then
      return jsonb_build_object('ok', false, 'error', 'already_voted');
    end if;

    select count(*) into ip_hour from public.forecasts
    where ip_hash = v_ip and created_at > now() - interval '1 hour';
    if ip_hour >= 3 then
      return jsonb_build_object('ok', false, 'error', 'ip_limit');
    end if;

    select count(*) into ip_day from public.forecasts
    where ip_hash = v_ip and created_at > now() - interval '24 hours';
    if ip_day >= 5 then
      return jsonb_build_object('ok', false, 'error', 'ip_limit');
    end if;
  end if;

  select count(*) into recent from (select 1 from public.forecasts where created_at > now() - interval '1 minute' limit 300) q;
  if recent >= 300 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  begin
    insert into public.forecasts (device_hash, nick, weight_kg, ip_hash, client_hash)
    values (h, v_nick, w, v_ip, v_client);
  exception when unique_violation then
    select * into existing from public.forecasts where device_hash = h;
    if found then
      return jsonb_build_object('ok', false, 'error', 'already_submitted',
        'forecast', jsonb_build_object('weight_kg', existing.weight_kg, 'nick', case when existing.nick_hidden then null else existing.nick end));
    end if;
    return jsonb_build_object('ok', false, 'error', 'nick_taken');
  end;

  return jsonb_build_object('ok', true,
    'forecast', jsonb_build_object('weight_kg', w, 'nick', v_nick));
end $$;
