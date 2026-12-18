-- Контент-машина: дозвіл на майданчик instagram_story у черзі публікацій.
alter table public.content_queue drop constraint if exists content_queue_platforms_check;
alter table public.content_queue add constraint content_queue_platforms_check check (
  cardinality(platforms) > 0
  and platforms <@ array['instagram'::text, 'instagram_story'::text, 'facebook'::text, 'threads'::text, 'youtube'::text, 'tiktok'::text]
);
