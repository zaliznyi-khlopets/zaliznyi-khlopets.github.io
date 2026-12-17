-- Черга публікацій контент-машини: затвердження в Telegram в 1 клік і запуск за розкладом.
-- ROLLBACK:
--   drop index if exists public.content_queue_status_sched_idx;
--   drop table if exists public.content_queue;

create table if not exists public.content_queue (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  platforms text[] not null check (cardinality(platforms) > 0 and platforms <@ array['instagram','facebook','threads','youtube','tiktok']),
  title text,
  caption text not null,
  first_comment text,
  media_path text,
  cover_path text,
  utm_campaign text,
  scheduled_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','publishing','published','failed','rejected')),
  tg_message_id bigint,
  publish_log jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists content_queue_status_sched_idx
  on public.content_queue (status, scheduled_at);

alter table public.content_queue enable row level security;
