-- Close cross-farm writes: an UPDATE may only reach rows the caller owns, and only signed-in
-- users get the write policies. The baseline creates the same definitions, so this changes only a
-- database that still has older ones. Safe to run more than once.
-- Applied to production as plain SQL on 2026-12-07, so its migration history does not list this file.

alter policy "Enable update for users based on user_id" on public.sows
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
alter policy "Enable insert for users based on user_id" on public.sows to authenticated;
alter policy "Enable delete for users based on user_id" on public.sows to authenticated;

alter policy "Enable update for users based on user_id" on public.boars
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
alter policy "Enable insert for users based on user_id" on public.boars to authenticated;
alter policy "Enable delete for users based on user_id" on public.boars to authenticated;

alter policy "Enable update for users based on user_id" on public.medicines
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
alter policy "Enable insert for users based on user_id" on public.medicines to authenticated;
alter policy "Enable delete for users based on user_id" on public.medicines to authenticated;

alter policy "Enable update for users based on user_id" on public.breedings
  to authenticated
  using (exists (select 1 from public.sows where sows.id = breedings.sow_id and sows.user_id = auth.uid()))
  with check (exists (select 1 from public.sows where sows.id = breedings.sow_id and sows.user_id = auth.uid()));
alter policy "Enable insert for users based on user_id" on public.breedings to authenticated;
alter policy "Enable delete for users based on user_id" on public.breedings to authenticated;

alter policy "Enable update for users based on user_id" on public.litters
  to authenticated
  using (exists (select 1 from public.sows where sows.id = litters.sow_id and sows.user_id = auth.uid()))
  with check (exists (select 1 from public.sows where sows.id = litters.sow_id and sows.user_id = auth.uid()));
alter policy "Enable insert for users based on user_id" on public.litters to authenticated;
alter policy "Enable delete for users based on user_id" on public.litters to authenticated;

alter policy "Enable update for users based on user_id" on public.medical_records
  to authenticated
  using (exists (select 1 from public.sows where sows.id = medical_records.sow_id and sows.user_id = auth.uid()))
  with check (exists (select 1 from public.sows where sows.id = medical_records.sow_id and sows.user_id = auth.uid()));
alter policy "Enable insert for users based on user_id" on public.medical_records to authenticated;
alter policy "Enable delete for users based on user_id" on public.medical_records to authenticated;

alter policy "Enable update for users based on user_id" on public.sow_breeds
  to authenticated
  using (exists (select 1 from public.sows where sows.id = sow_breeds.sow_id and sows.user_id = auth.uid()))
  with check (exists (select 1 from public.sows where sows.id = sow_breeds.sow_id and sows.user_id = auth.uid()));
alter policy "Enable insert for users based on user_id" on public.sow_breeds to authenticated;
alter policy "Enable delete for users based on user_id" on public.sow_breeds to authenticated;
