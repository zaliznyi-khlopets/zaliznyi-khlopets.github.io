-- Офіційна дата фінального ефіру: неділя, 3 січня 2027, 19:00 за Києвом (17:00 UTC).
-- У цей момент прийом прогнозів автоматично закривається, а на головній іде живий відлік.
-- ROLLBACK: update public.settings set finale_air_at = null, updated_at = now() where id = true;

update public.settings
   set finale_air_at = timestamptz '2027-01-03 19:00:00+02',
       updated_at = now()
 where id = true;
