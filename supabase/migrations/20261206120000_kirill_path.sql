-- Шлях Кирила за його відкритими записами. Старт 190 кг — окрема точка «ефір 0»,
-- ефір N — вага, показана в N-му ефірі (так само вносить бот: «168.4 ефір 10»).
-- Публікація — 21:00 UTC дня ефіру, тобто після ефіру за Києвом.
-- ROLLBACK: delete from public.weigh_ins where episode between 1 and 9;
--           update public.weigh_ins set episode = 1 where episode = 0;
--           alter table public.weigh_ins drop constraint weigh_ins_episode_check,
--             add constraint weigh_ins_episode_check check (episode between 1 and 60);
alter table public.weigh_ins drop constraint weigh_ins_episode_check,
  add constraint weigh_ins_episode_check check (episode between 0 and 60);
update public.weigh_ins set episode = 0 where episode = 1 and weight_kg = 190.0;
insert into public.weigh_ins (episode, weight_kg, publish_at) values
  (1, 183.0, timestamptz '2026-10-04 21:00:00+00'),
  (2, 180.0, timestamptz '2026-10-11 21:00:00+00'),
  (3, 176.0, timestamptz '2026-10-18 21:00:00+00'),
  (4, 175.0, timestamptz '2026-10-25 21:00:00+00'),
  (5, 169.0, timestamptz '2026-11-01 21:00:00+00'),
  (6, 166.0, timestamptz '2026-11-08 21:00:00+00'),
  (7, 162.0, timestamptz '2026-11-15 21:00:00+00'),
  (8, 156.0, timestamptz '2026-11-22 21:00:00+00'),
  (9, 155.0, timestamptz '2026-11-29 21:00:00+00')
on conflict (episode) do update set weight_kg = excluded.weight_kg, publish_at = excluded.publish_at;
