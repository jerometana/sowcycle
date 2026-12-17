-- Web push reminders for the day-21 and day-42 checks. Safe to run more than once.
--
-- push_subscriptions holds one row per browser that turned reminders on. A signed-in user sees,
-- adds and removes only their own rows. reminder_deliveries records what the daily job already
-- sent, so it does not send twice; only the service role reads or writes it.

create table if not exists public.push_subscriptions (
  id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null default auth.uid(),
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  constraint push_subscriptions_pkey primary key (id),
  constraint push_subscriptions_endpoint_key unique (endpoint),
  constraint push_subscriptions_user_id_fkey foreign key (user_id)
    references auth.users (id) on delete cascade,
  constraint push_subscriptions_endpoint_check
    check (endpoint ~ '^https://' and length(endpoint) <= 2048),
  constraint push_subscriptions_keys_check check (length(p256dh) <= 255 and length(auth) <= 255)
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

create table if not exists public.reminder_deliveries (
  subscription_id uuid not null,
  reminder_key text not null,
  sent_at timestamptz not null default now(),
  constraint reminder_deliveries_pkey primary key (subscription_id, reminder_key),
  constraint reminder_deliveries_subscription_id_fkey foreign key (subscription_id)
    references public.push_subscriptions (id) on delete cascade
);

alter table public.push_subscriptions enable row level security;
alter table public.reminder_deliveries enable row level security;

-- Supabase's default privileges grant new tables to anon and authenticated, so start from nothing.
revoke all on public.push_subscriptions, public.reminder_deliveries from public, anon, authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;
grant select, insert, delete on public.reminder_deliveries to service_role;

drop policy if exists "Enable select for users based on user_id" on public.push_subscriptions;
create policy "Enable select for users based on user_id" on public.push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Enable insert for users based on user_id" on public.push_subscriptions;
create policy "Enable insert for users based on user_id" on public.push_subscriptions
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Enable delete for users based on user_id" on public.push_subscriptions;
create policy "Enable delete for users based on user_id" on public.push_subscriptions
  for delete to authenticated using ((select auth.uid()) = user_id);
