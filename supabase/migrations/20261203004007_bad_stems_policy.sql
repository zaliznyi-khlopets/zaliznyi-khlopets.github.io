-- Явный запрет прямого доступа к private.bad_stems (убирает INFO rls_enabled_no_policy у security advisor).
-- ROLLBACK: drop policy no_direct_access on private.bad_stems;
create policy no_direct_access on private.bad_stems for all to anon, authenticated using (false) with check (false);
