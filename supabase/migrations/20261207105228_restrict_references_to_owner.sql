-- A row may only point at a boar or medicine of the caller's own farm, and only signed-in users
-- may execute the breeding functions. Safe to run more than once.
-- UPDATE keeps the reference test out of USING, so an owner can still repair such a row.

alter policy "Enable insert for users based on user_id" on public.breedings
  with check (
    exists (select 1 from public.sows where sows.id = breedings.sow_id and sows.user_id = auth.uid())
    and (boar_id is null
      or exists (select 1 from public.boars where boars.id = breedings.boar_id and boars.user_id = auth.uid())));
alter policy "Enable update for users based on user_id" on public.breedings
  with check (
    exists (select 1 from public.sows where sows.id = breedings.sow_id and sows.user_id = auth.uid())
    and (boar_id is null
      or exists (select 1 from public.boars where boars.id = breedings.boar_id and boars.user_id = auth.uid())));

alter policy "Enable insert for users based on user_id" on public.litters
  with check (
    exists (select 1 from public.sows where sows.id = litters.sow_id and sows.user_id = auth.uid())
    and (boar_id is null
      or exists (select 1 from public.boars where boars.id = litters.boar_id and boars.user_id = auth.uid())));
alter policy "Enable update for users based on user_id" on public.litters
  with check (
    exists (select 1 from public.sows where sows.id = litters.sow_id and sows.user_id = auth.uid())
    and (boar_id is null
      or exists (select 1 from public.boars where boars.id = litters.boar_id and boars.user_id = auth.uid())));

alter policy "Enable insert for users based on user_id" on public.medical_records
  with check (
    exists (select 1 from public.sows where sows.id = medical_records.sow_id and sows.user_id = auth.uid())
    and (medicine_id is null
      or exists (select 1 from public.medicines where medicines.id = medical_records.medicine_id and medicines.user_id = auth.uid())));
alter policy "Enable update for users based on user_id" on public.medical_records
  with check (
    exists (select 1 from public.sows where sows.id = medical_records.sow_id and sows.user_id = auth.uid())
    and (medicine_id is null
      or exists (select 1 from public.medicines where medicines.id = medical_records.medicine_id and medicines.user_id = auth.uid())));

alter policy "Enable insert for users based on user_id" on public.sow_breeds
  with check (
    exists (select 1 from public.sows where sows.id = sow_breeds.sow_id and sows.user_id = auth.uid())
    and exists (select 1 from public.boars where boars.id = sow_breeds.breed_id and boars.user_id = auth.uid()));
alter policy "Enable update for users based on user_id" on public.sow_breeds
  with check (
    exists (select 1 from public.sows where sows.id = sow_breeds.sow_id and sows.user_id = auth.uid())
    and exists (select 1 from public.boars where boars.id = sow_breeds.breed_id and boars.user_id = auth.uid()));

create or replace function public.record_breeding(
  p_sow_id bigint,
  p_boar_id bigint,
  p_breed_date timestamptz,
  p_expected_farrow_date timestamptz
) returns public.breedings
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_breeding public.breedings;
begin
  perform 1 from public.sows where id = p_sow_id for update;
  if not found then
    raise exception 'sow % not found', p_sow_id using errcode = 'P0002';
  end if;

  -- Row-level security hides other farms' boars, as it does their sows above.
  if p_boar_id is not null and not exists (select 1 from public.boars where id = p_boar_id) then
    raise exception 'boar % not found', p_boar_id using errcode = 'P0002';
  end if;

  select * into v_breeding from public.breedings
  where sow_id = p_sow_id and actual_farrow_date is null and coalesce(is_aborted, false) = false
  order by breed_date desc limit 1;
  if found then
    -- A retry of the same request returns the existing row; a different request must not be silently dropped.
    if v_breeding.breed_date::date = p_breed_date::date and v_breeding.boar_id is not distinct from p_boar_id then
      return v_breeding;
    end if;
    raise exception 'แม่พันธุ์ตัวนี้มีการผสมที่ยังไม่คลอดอยู่แล้ว' using errcode = 'SC409';
  end if;

  insert into public.breedings (sow_id, boar_id, breed_date, expected_farrow_date)
  values (p_sow_id, p_boar_id, p_breed_date, p_expected_farrow_date)
  returning * into v_breeding;

  update public.sows set is_available = false, updated_at = now() where id = p_sow_id;

  return v_breeding;
end;
$$;

revoke execute on function public.record_breeding(bigint, bigint, timestamptz, timestamptz) from public, anon;
revoke execute on function public.record_farrow(bigint, timestamptz, int, int, int, numeric, boolean) from public, anon;
grant execute on function public.record_breeding(bigint, bigint, timestamptz, timestamptz) to authenticated;
grant execute on function public.record_farrow(bigint, timestamptz, int, int, int, numeric, boolean) to authenticated;
