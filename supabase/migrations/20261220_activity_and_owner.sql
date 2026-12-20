-- Active-user counts and the owner dashboard.
-- Adds two tables and one function. Does not change or delete existing data.
-- Safe to run more than once.

-- When each account last used Progrex (no details of what they did)
create table if not exists public.user_activity (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  days_active integer not null default 1
);
alter table public.user_activity enable row level security;
revoke all on public.user_activity from anon, authenticated;
grant select, insert, update, delete on public.user_activity to service_role;

-- The app calls this every couple of minutes while it's open. It can only
-- touch the caller's own row and always uses the server's clock.
create or replace function public.touch_activity()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.user_activity (user_id) values (auth.uid())
  on conflict (user_id) do update
    set last_seen = now(),
        days_active = public.user_activity.days_active
          + case when public.user_activity.last_seen::date < now()::date then 1 else 0 end
    where public.user_activity.last_seen < now() - interval '1 minute';
end;
$$;
revoke all on function public.touch_activity() from public, anon;
grant execute on function public.touch_activity() to authenticated;

-- Accounts allowed to open the owner dashboard. Only the server reads this.
create table if not exists public.app_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;
grant select, insert, update, delete on public.app_admins to service_role;

-- To make yourself the owner, run this once with the email you sign in with:
--   insert into public.app_admins (user_id)
--   select id from auth.users where lower(email) = lower('you@example.com')
--   on conflict do nothing;
