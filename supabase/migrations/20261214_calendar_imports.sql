-- Calendars imported into Progrex (Canvas, Google Calendar, Outlook...).
-- Adds one table. Does not change or delete any existing data.
-- Safe to run more than once.

create table if not exists public.calendar_imports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  url         text not null check (char_length(url) <= 2000),
  color       text not null default '#5B7BC0' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  cat_id      text,
  items       jsonb not null default '{}'::jsonb check (jsonb_typeof(items) = 'object' and pg_column_size(items) < 524288),
  last_synced timestamptz,
  last_error  text,
  created_at  timestamptz not null default now()
);
create index if not exists calendar_imports_user_idx on public.calendar_imports (user_id);

alter table public.calendar_imports enable row level security;

-- People can see their own imports. Adding, syncing and removing go through the
-- server, which checks the link is a real public calendar first.
drop policy if exists "calendar_imports own select" on public.calendar_imports;
create policy "calendar_imports own select" on public.calendar_imports for select to authenticated using (user_id = auth.uid());

revoke all on public.calendar_imports from anon, authenticated;
grant select (id, name, color, cat_id, last_synced, last_error, created_at) on public.calendar_imports to authenticated;
grant select, insert, update, delete on public.calendar_imports to service_role;
