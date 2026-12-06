-- Тест аналітики: RLS, білий список, очистка props, rate limit, воронка. Запуск: psql "$DB_URL" -f supabase/tests/analytics.sql (або execute_sql).
-- Усе в транзакції з відкатом; відмовляється працювати, якщо в analytics_events уже є жива статистика (> 200 рядків).
begin;
do $$
declare r jsonb; n int; hit boolean; a jsonb; t jsonb;
  v1 text := 'synthetic-visitor-01'; v2 text := 'synthetic-visitor-02'; s1 text := 'synthetic-session-01'; s2 text := 'synthetic-session-02';
begin
  if (select count(*) from public.analytics_events) > 200 then raise exception 'В analytics_events живі дані: запускай на пустій базі або на ветці Supabase'; end if;
  delete from public.analytics_events; -- усередині транзакції, буде відкочено

  set local role anon;
  hit := false; begin perform 1 from public.analytics_events; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не читає analytics_events';
  hit := false; begin insert into public.analytics_events (visitor, session, name) values ('x', 'synthetic-session-xx', 'page_open'); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не пише в analytics_events напряму';
  hit := false; begin perform public.bot_analytics(); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не може звати bot_analytics';
  hit := false; begin perform private.analytics_window(null); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не може звати private.analytics_window';

  assert public.track_events('bad', s1, 'instagram', '[]')->>'error' = 'bad_visitor', 'поганий visitor';
  assert public.track_events(v1, 'bad', 'instagram', '[]')->>'error' = 'bad_session', 'поганий session';
  assert public.track_events(v1, s1, 'instagram', '{}')->>'error' = 'bad_events', 'events має бути масивом';

  -- visitor 1: Instagram, повна воронка до результату; в props сміття, яке має відсіятись
  r := public.track_events(v1, s1, 'instagram', jsonb_build_array(
    jsonb_build_object('n', 'page_open', 'p', jsonb_build_object('p', 'home', 'utm_s', 'zaliznyi', 'Bad', 1, 'nested', jsonb_build_object('a', 1), 'long', repeat('я', 100))),
    jsonb_build_object('n', 'section_view', 'p', jsonb_build_object('s', 'game')),
    jsonb_build_object('n', 'game_start'),
    jsonb_build_object('n', 'result_shown'),
    jsonb_build_object('n', 'avenue_click'),
    jsonb_build_object('n', 'not_in_whitelist'),
    '"строка"'::jsonb));
  assert (r->>'ok')::boolean and (r->>'saved')::int = 5, 'збережено 5 з 7 (невідоме й не-об''єкт пропущені), а ' || r::text;
  -- visitor 2: TikTok, дійшов лише до секції
  perform public.track_events(v2, s2, 'tiktok', '[{"n":"page_open","p":{"p":"home"}},{"n":"section_view","p":{"s":"game"}}]'::jsonb);
  perform public.track_events(v2, s2, 'whatever', '[{"n":"page_open"}]'::jsonb); -- невідомий source -> other

  reset role;
  assert (select count(*) from public.analytics_events where name = 'page_open') = 3, 'page_open ×3';
  assert (select props from public.analytics_events where name = 'page_open' order by id limit 1) = jsonb_build_object('p', 'home', 'utm_s', 'zaliznyi', 'long', repeat('я', 40)), 'props очищені: без Bad/nested, рядок до 40';
  assert (select count(distinct visitor) from public.analytics_events) = 2, 'два visitor';
  assert (select max(length(visitor)) from public.analytics_events) = 64 and (select count(*) from public.analytics_events where visitor in (v1, v2)) = 0, 'visitor зберігається лише хешем';
  assert (select source from public.analytics_events where session = s2 order by id desc limit 1) = 'other', 'невідомий source -> other';

  a := public.bot_analytics();
  t := a->'all';
  assert (t->>'visitors')::int = 2, 'унікальних 2';
  assert (t->'funnel'->0->>'n')::int = 2 and (t->'funnel'->1->>'n')::int = 2 and (t->'funnel'->2->>'n')::int = 1 and (t->'funnel'->3->>'n')::int = 1 and (t->'funnel'->4->>'n')::int = 0,
    'воронка 2→2→1→1→0, а ' || (t->'funnel')::text;
  assert (t->'sources'->>'instagram')::int = 1 and (t->'sources'->>'tiktok')::int = 1, 'джерела за першою подією візитера';
  assert (t->'avenue'->>'clicks')::int = 1 and (t->'avenue'->>'visitors')::int = 1, 'клік на Avenue';
  assert (a->'today'->>'visitors')::int = 2, 'сьогодні 2';
  assert (t->'d1'->>'of')::int = 0, 'D1: когорта сьогоднішня, ще не доросла';

  -- D1: v1 «прийшов» вчора і повернувся сьогодні
  update public.analytics_events set created_at = now() - interval '1 day' where visitor = (select visitor from public.analytics_events where session = s1 limit 1) and name = 'page_open';
  t := public.bot_analytics()->'all';
  assert (t->'d1'->>'of')::int = 1 and (t->'d1'->>'back')::int = 1, 'D1: 1 з 1, а ' || (t->'d1')::text;

  -- rate limit: 300 подій за 10 хв на visitor
  insert into public.analytics_events (visitor, session, name) select (select visitor from public.analytics_events where session = s1 limit 1), s1, 'page_open' from generate_series(1, 300);
  set local role anon;
  assert public.track_events(v1, s1, 'instagram', '[{"n":"page_open"}]')->>'error' = 'rate_limited', 'rate limit на visitor';
end $$;
rollback;
