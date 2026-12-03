-- Стартовая запись: эфир 1 (04.10.2026, 19:00 Киев = 16:00 UTC), 190 кг, опубликовано.
-- ROLLBACK: delete from public.weigh_ins where episode = 1;
insert into public.weigh_ins (episode, weight_kg, publish_at)
values (1, 190.0, timestamptz '2026-10-04 16:00:00+00')
on conflict (episode) do nothing;
