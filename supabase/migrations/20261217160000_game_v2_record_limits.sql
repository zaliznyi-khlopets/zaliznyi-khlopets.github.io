-- Залізний хлопець 2.0: підтримка необмеженого Експрес-режиму та босів у таблиці рекордів (до 500 кг).
-- ROLLBACK (вручну):
--   update public.settings set rec_max_kg = 150, rec_max_kg_per_s = 2, rec_max_speed_mps = 60, updated_at = now() where id;
--   alter table public.records drop constraint if exists records_kg_check;
--   alter table public.records alter column kg type numeric(4,1);
--   alter table public.records add constraint records_kg_check check (kg between 0 and 150);

alter table public.records drop constraint if exists records_kg_check;
alter table public.records alter column kg type numeric(5,1);
alter table public.records add constraint records_kg_check check (kg between 0 and 500);

update public.settings
set rec_max_kg = 500,
    rec_max_kg_per_s = 3.5,
    rec_max_speed_mps = 75,
    updated_at = now()
where id;
