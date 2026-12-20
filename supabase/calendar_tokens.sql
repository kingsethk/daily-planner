-- Add this to your Supabase SQL Editor
-- Creates the table that stores each user's secret calendar token.
-- Safe to run more than once (IF NOT EXISTS + DROP POLICY IF EXISTS).

create table if not exists calendar_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null unique,
  token text not null unique default encode(gen_random_bytes(32), 'hex'),
  created_at timestamptz default now()
);

-- The feed function reads tokens with the service role (server only).
-- Signed-in users can manage only their own token from the app.
alter table calendar_tokens enable row level security;

drop policy if exists "Users can read own token" on calendar_tokens;
create policy "Users can read own token" on calendar_tokens
  for select using (auth.uid() = user_id);

drop policy if exists "Users can insert own token" on calendar_tokens;
create policy "Users can insert own token" on calendar_tokens
  for insert with check (auth.uid() = user_id);

drop policy if exists "Users can update own token" on calendar_tokens;
create policy "Users can update own token" on calendar_tokens
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own token" on calendar_tokens;
create policy "Users can delete own token" on calendar_tokens
  for delete using (auth.uid() = user_id);
