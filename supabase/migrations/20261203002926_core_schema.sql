-- Залізний хлопець: ядро схемы (таблицы, RLS, закрытая схема private)
-- ROLLBACK (вручную):
--   drop table if exists public.bot_invites, public.bot_chats, public.events, public.records,
--     public.forecasts, public.weigh_ins, public.settings cascade;
--   drop schema if exists private cascade;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- Настройки: одна строка. Читает/пишет только service_role (бот) и security definer функции.
create table public.settings (
  id boolean primary key default true check (id),
  episode1_date date not null default date '2026-10-04',
  finale_air_at timestamptz,
  finale_result_kg numeric(4,1) check (finale_result_kg between 40 and 400),
  finale_result_publish_at timestamptz,
  -- Порог правдоподобия рекордов (подстраивается без деплоя)
  rec_min_duration_ms int not null default 5000,
  rec_max_duration_ms int not null default 1800000,
  rec_max_kg numeric(5,1) not null default 150,
  rec_max_kg_per_s numeric(5,2) not null default 2,
  rec_max_speed_mps numeric(6,1) not null default 60,
  -- Секреты, только на сервере
  cron_key text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  pepper text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  updated_at timestamptz not null default now(),
  check ((finale_result_kg is null) = (finale_result_publish_at is null))
);
insert into public.settings (id) values (true);

-- Вес по эфирам. Аноним видит только publish_at <= now().
create table public.weigh_ins (
  id bigint generated always as identity primary key,
  episode int not null unique check (episode between 1 and 60),
  weight_kg numeric(4,1) not null check (weight_kg between 40 and 400),
  publish_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Прогнозы: один на устройство (device_hash = sha256(pepper:device_id)), ID устройства не хранится.
create table public.forecasts (
  id bigint generated always as identity primary key,
  device_hash text not null unique,
  nick text check (nick is null or char_length(nick) between 1 and 20),
  nick_hidden boolean not null default false,
  weight_kg numeric(4,1) not null check (weight_kg between 60 and 250),
  created_at timestamptz not null default now()
);
create index forecasts_created_at_idx on public.forecasts (created_at);
create index forecasts_weight_idx on public.forecasts (weight_kg);

-- Рекорды «Рейса дня». day = дата seed (Киев).
create table public.records (
  id bigint generated always as identity primary key,
  device_hash text not null,
  nick text not null check (char_length(nick) between 1 and 20),
  kg numeric(4,1) not null check (kg between 0 and 150),
  distance_m int not null check (distance_m between 0 and 100000),
  duration_ms int not null check (duration_ms between 1000 and 1800000),
  day_seed int not null,
  day date not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index records_day_idx on public.records (day, kg desc) where not hidden;
create index records_device_idx on public.records (device_hash, created_at desc);
create index records_nick_idx on public.records (lower(nick));

-- Аналитика: тип, источник/utm, время. Без персональных данных.
create table public.events (
  id bigint generated always as identity primary key,
  device_hash text,
  type text not null check (type ~ '^[a-z][a-z0-9_]{1,31}$'),
  source text check (char_length(source) <= 64),
  medium text check (char_length(medium) <= 64),
  campaign text check (char_length(campaign) <= 64),
  created_at timestamptz not null default now()
);
create index events_created_at_idx on public.events (created_at);
create index events_type_idx on public.events (type, created_at);

-- Белый список chat_id бота и одноразовые коды-приглашения (хранится только sha256 кода).
create table public.bot_chats (
  chat_id bigint primary key,
  role text not null check (role in ('owner', 'editor')),
  created_at timestamptz not null default now()
);
create unique index bot_chats_one_owner on public.bot_chats (role) where role = 'owner';

create table public.bot_invites (
  code_hash text primary key,
  role text not null check (role in ('owner', 'editor')),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by bigint
);

-- RLS везде. Прямого доступа у анонима нет, кроме чтения опубликованного веса.
alter table public.settings enable row level security;
alter table public.weigh_ins enable row level security;
alter table public.forecasts enable row level security;
alter table public.records enable row level security;
alter table public.events enable row level security;
alter table public.bot_chats enable row level security;
alter table public.bot_invites enable row level security;

revoke all on public.settings, public.weigh_ins, public.forecasts, public.records,
  public.events, public.bot_chats, public.bot_invites from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.weigh_ins to anon, authenticated;
create policy weigh_ins_published_only on public.weigh_ins
  for select to anon, authenticated using (publish_at <= now());

create policy no_direct_access on public.settings for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on public.forecasts for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on public.records for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on public.events for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on public.bot_chats for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on public.bot_invites for all to anon, authenticated using (false) with check (false);
