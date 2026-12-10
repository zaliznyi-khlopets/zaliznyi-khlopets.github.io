-- Тесты RLS и RPC. Запуск: psql "$DB_URL" -f supabase/tests/rls_and_rpc.sql  (или SQL editor / execute_sql).
-- Всё внутри транзакции и откатывается: боевые данные не трогаются. Любая неудача = исключение с названием проверки.
begin;

do $$
declare
  r jsonb; n int; seed int; hit boolean;
  dev1 text := 'testdevice-0001'; dev2 text := 'testdevice-0002';
begin
  -- защита: тест чистит таблицы (внутри транзакции, с откатом), на живых данных не запускаем
  if (select count(*) from public.forecasts) > 50 or (select count(*) from public.records) > 50 then
    raise exception 'В базе живые данные: запускай тест на пустой базе или на ветке Supabase';
  end if;
  delete from public.forecasts; delete from public.records; delete from public.events;
  delete from public.weigh_ins where episode <> 1;
  update public.settings set finale_air_at = null, finale_result_kg = null, finale_result_publish_at = null;

  -- подготовка (от имени владельца): неопубликованный эфир 2 в будущем
  insert into public.weigh_ins (episode, weight_kg, publish_at) values (2, 180.5, now() + interval '1 day');

  set local role anon;

  -- ===== аноним: вес =====
  select count(*) into n from public.weigh_ins;
  assert n = 1, 'anon видит только опубликованный вес (1 строка), а видит ' || n;
  assert (select count(*) from public.weigh_ins where episode = 2) = 0, 'anon не видит эфир 2';
  assert jsonb_array_length(public.get_state()->'weights') = 1, 'get_state не отдаёт неопубликованное';
  assert (public.get_state()->'current'->>'weight_kg')::numeric = 190, 'current = стартовые 190';

  hit := false;
  begin insert into public.weigh_ins (episode, weight_kg) values (3, 100); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не может писать в weigh_ins';
  hit := false;
  begin update public.weigh_ins set weight_kg = 1; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не может менять weigh_ins';
  hit := false;
  begin delete from public.weigh_ins; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не может удалять weigh_ins';

  -- ===== аноним: остальные таблицы закрыты целиком =====
  hit := false; begin perform 1 from public.settings; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не читает settings';
  hit := false; begin perform 1 from public.forecasts; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не читает forecasts';
  hit := false; begin perform 1 from public.records; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не читает records';
  hit := false; begin insert into public.records (device_hash, nick, kg, distance_m, duration_ms, day_seed, day) values ('x', 'x', 1, 1, 5000, 1, now()::date); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не пишет в records напрямую';
  hit := false; begin insert into public.forecasts (device_hash, weight_kg) values ('x', 100); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не пишет в forecasts напрямую';
  hit := false; begin perform 1 from public.events; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не читает events';
  hit := false; begin perform 1 from public.bot_chats; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не читает bot_chats';
  hit := false; begin perform 1 from public.bot_invites; exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не читает bot_invites';
  hit := false; begin perform public.bot_stats(); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не может звать bot_stats';
  hit := false; begin perform public.bot_claim_invite('x', 1); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не может звать bot_claim_invite';
  hit := false; begin perform public.bot_hide_nick('x'); exception when insufficient_privilege then hit := true; end;
  assert hit, 'anon не может звать bot_hide_nick';

  -- ===== прогноз =====
  r := public.submit_forecast(dev1, 120.5, 'Тестер');
  assert r->>'ok' = 'true' and (r->'forecast'->>'weight_kg')::numeric = 120.5, 'прогноз принят: ' || r;
  r := public.submit_forecast(dev1, 99, 'Інший');
  assert r->>'error' = 'already_submitted', 'второй прогноз с устройства отклонён: ' || r;
  assert r->'forecast'->>'weight_kg' = '120.5', 'already_submitted возвращает прежний прогноз';
  assert public.submit_forecast(dev2, 101, '@тестер')->>'error' = 'nick_taken', 'повтор @ника без учёта регистра и @ отклонён';
  assert public.submit_forecast(dev2, 101, '@@@')->>'error' = 'nick_chars', 'ник только из @ отклонён';
  assert public.submit_forecast(dev2, 30, null)->>'error' = 'bad_weight', 'вес вне 60–250';
  assert public.submit_forecast(dev2, 300, null)->>'error' = 'bad_weight', 'вес вне 60–250';
  assert public.submit_forecast('short', 100, null)->>'error' = 'bad_device', 'короткий device_id';
  assert public.submit_forecast(dev2, 100, 'хуй')->>'error' = 'nick_rejected', 'мат в нике';
  assert public.submit_forecast(dev2, 100, repeat('а', 21))->>'error' = 'nick_too_long', 'ник > 20';
  assert public.submit_forecast(dev2, 100, '<b>x</b>')->>'error' = 'nick_chars', 'html в нике';
  r := public.submit_forecast(dev2, 100.04, null);
  assert r->>'ok' = 'true' and r->'forecast'->>'nick' is null, 'ник по желанию';
  r := public.get_my_forecast(dev1);
  assert r->>'found' = 'true' and r->'result' = 'null'::jsonb, 'get_my_forecast: найден, итога ещё нет';
  assert public.get_my_forecast('unknown-device-1')->>'found' = 'false', 'get_my_forecast: чужое устройство не найдено';
  r := public.get_forecast_stats();
  assert r->>'result_published' = 'false' and (r->>'total')::int = 0 and jsonb_array_length(r->'bins') = 0, 'до финала гистограмма и статистика скрыты: ' || r;
  assert public.get_finale(dev1)->>'result_published' = 'false', 'итог не опубликован';

  -- ===== рекорды =====
  seed := (public.get_state()->'day'->>'seed')::int;
  r := public.submit_record(dev1, 'Тестер', 27.5, 900, 60000, seed);
  assert r->>'ok' = 'true' and r->>'rank_day' = '1', 'рекорд принят, 1 место: ' || r;
  assert public.submit_record(dev1, 'Тестер', 28, 900, 60000, seed)->>'error' = 'too_fast', 'два забега подряд мгновенно';
  assert public.submit_record(dev2, 'Тестер2', 100, 900, 10000, seed)->>'error' = 'implausible', '100 кг за 10 секунд';
  assert public.submit_record(dev2, 'Тестер2', 5, 900000, 10000, seed)->>'error' in ('implausible', 'bad_values'), 'нереальная скорость';
  assert public.submit_record(dev2, 'Тестер2', 5, 100, 60000, seed - 5)->>'error' = 'bad_seed', 'чужой seed';
  assert public.submit_record(dev2, 'Тестер2', 5, 100, 1000, seed)->>'error' = 'bad_values', 'слишком короткий забег';
  assert public.submit_record(dev2, 'Тестер2', -1, 100, 60000, seed)->>'error' = 'bad_values', 'отрицательные кг';
  assert public.submit_record(dev2, 'хуй', 5, 100, 60000, seed)->>'error' = 'nick_rejected', 'мат в нике рекорда';
  assert public.submit_record(dev2, '', 5, 100, 60000, seed)->>'error' = 'nick_empty', 'пустой ник рекорда';
  r := public.get_leaderboard('day', 10, dev1);
  assert (r->>'total')::int = 1 and r->'entries'->0->>'nick' = 'Тестер' and r->'me'->>'pos' = '1', 'топ дня: ' || r;
  assert public.get_leaderboard('week', 10)->>'total' = '1', 'топ недели';
  assert public.get_leaderboard('year')->>'error' = 'bad_period', 'неизвестный период';

  -- ===== аналитика =====
  assert public.log_event('visit', 'Instagram', 'story', null, dev1)->>'ok' = 'true', 'событие принято';
  assert public.log_event('Bad Type')->>'error' = 'bad_type', 'плохой тип события';
  assert public.check_nick('Кирило')->>'nick' = 'Кирило', 'check_nick пропускает нормальный ник';
  assert public.check_nick('fuck')->>'error' = 'nick_rejected', 'check_nick режет мат';

  reset role;

  -- ===== из-под владельца проверяем, что записалось правильно =====
  assert (select source from public.events where type = 'visit') = 'instagram', 'source нормализован';
  assert (select count(*) from public.forecasts where device_hash in (dev1, dev2)) = 0, 'device_id в открытом виде не хранится';
  assert public.bot_hide_nick('тестер')->>'records' = '1', 'bot_hide_nick прячет рекорд (регистр не важен)';
  assert public.bot_hide_nick('Тестер')->>'forecasts' = '0', 'повторно уже нечего прятать';
  set local role anon;
  assert public.get_leaderboard('day')->>'total' = '0', 'скрытый рекорд пропал из топа';
  reset role;

  -- ===== финал: закрытие прогноза и раскрытие итога =====
  update public.settings set finale_air_at = now() - interval '1 minute';
  set local role anon;
  assert public.submit_forecast('testdevice-0003', 100, null)->>'error' = 'closed', 'после начала эфира финала прогноз закрыт';
  assert public.get_state()->'finale'->>'forecast_open' = 'false', 'state: прогноз закрыт';
  reset role;

  update public.settings set finale_air_at = null, finale_result_kg = 120.0, finale_result_publish_at = now() + interval '1 hour';
  set local role anon;
  assert public.get_state()->'finale'->>'result_kg' is null, 'итог в будущем не виден в state';
  assert public.get_finale(dev1)->>'result_published' = 'false', 'итог в будущем не виден в get_finale';
  assert public.submit_forecast('testdevice-0004', 100, null)->>'error' = 'closed', 'итог введён: прогноз закрыт, даже если не опубликован';
  reset role;

  update public.settings set finale_result_publish_at = now() - interval '1 second';
  set local role anon;
  r := public.get_finale(dev1);
  assert r->>'result_published' = 'true' and (r->>'result_kg')::numeric = 120.0, 'итог раскрыт: ' || r;
  assert r->'top'->0->>'nick' is null and (r->'top'->0->>'diff_kg')::numeric = 0.5, 'топ-10: ближайший первый, скрытый ник (/del) не показан: ' || r;
  assert r->'me'->>'pos' = '1', 'me в топе';
  assert public.get_my_forecast(dev1)->'result'->>'rank' = '1', 'get_my_forecast показывает место после раскрытия';
  r := public.get_forecast_stats();
  assert r->>'result_published' = 'true' and (r->>'total')::int = 2 and jsonb_array_length(r->'bins') = 2, 'после финала гистограмма раскрыта (2 прогноза, 2 корзины): ' || r;
  reset role;
end $$;

rollback;
select 'rls_and_rpc: все проверки пройдены' as result;
