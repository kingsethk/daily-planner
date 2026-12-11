-- Progrex Plus: who has a paid subscription.
-- Adds one table. Does not change or delete any existing data.
-- Safe to run more than once.

create table if not exists public.subscriptions (
  user_id                uuid primary key references auth.users(id) on delete cascade,
  status                 text not null,
  stripe_customer_id     text,
  stripe_subscription_id text unique,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  updated_at             timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

-- People can read their own plan and nothing else. There is no insert, update or
-- delete policy: only the server (after Stripe confirms a payment) can write,
-- so nobody can give themselves Plus from the browser.
drop policy if exists "subscriptions own select" on public.subscriptions;
create policy "subscriptions own select" on public.subscriptions for select to authenticated using (user_id = auth.uid());

revoke all on public.subscriptions from anon, authenticated;
grant select (user_id, status, current_period_end, cancel_at_period_end) on public.subscriptions to authenticated;
grant select, insert, update, delete on public.subscriptions to service_role;
