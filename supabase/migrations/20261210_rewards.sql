-- Progrex rewards: XP, levels, streaks, badges and group leaderboards.
-- Adds one table and one function. Does not change or delete any existing data.
-- Safe to run more than once.

create table if not exists public.user_stats (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  xp           integer not null default 0 check (xp between 0 and 10000000),
  level        integer not null default 1 check (level between 1 and 10000),
  streak       integer not null default 0 check (streak between 0 and 100000),
  best_streak  integer not null default 0 check (best_streak between 0 and 100000),
  last_active  date,
  week_start   date,
  week_xp      integer not null default 0 check (week_xp between 0 and 1000000),
  badges       jsonb not null default '{}'::jsonb check (jsonb_typeof(badges) = 'object'),
  data         jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 262144),
  updated_at   timestamptz not null default now()
);

alter table public.user_stats enable row level security;

-- Each person reads and writes only their own row.
drop policy if exists "user_stats own select" on public.user_stats;
drop policy if exists "user_stats own insert" on public.user_stats;
drop policy if exists "user_stats own update" on public.user_stats;
drop policy if exists "user_stats own delete" on public.user_stats;
create policy "user_stats own select" on public.user_stats for select to authenticated using (user_id = auth.uid());
create policy "user_stats own insert" on public.user_stats for insert to authenticated with check (user_id = auth.uid());
create policy "user_stats own update" on public.user_stats for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "user_stats own delete" on public.user_stats for delete to authenticated using (user_id = auth.uid());

revoke all on public.user_stats from anon;
grant select, insert, update, delete on public.user_stats to authenticated;

-- Leaderboard for one group or club. Only that group's members can call it, and
-- it returns only the public numbers (never the private data column).
create or replace function public.group_leaderboard(p_group_id uuid)
returns table (
  user_id uuid, display_name text, role text, xp integer, level integer,
  streak integer, last_active date, week_start date, week_xp integer, badge_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select gm.user_id, gm.display_name, gm.role,
         coalesce(s.xp, 0), coalesce(s.level, 1), coalesce(s.streak, 0),
         s.last_active, s.week_start, coalesce(s.week_xp, 0),
         coalesce((select count(*)::integer from jsonb_object_keys(s.badges)), 0)
  from public.group_members gm
  left join public.user_stats s on s.user_id = gm.user_id
  where gm.group_id = p_group_id
    and public.is_group_member(p_group_id)
  order by coalesce(s.week_xp, 0) desc, coalesce(s.xp, 0) desc
  limit 100;
$$;

revoke execute on function public.group_leaderboard(uuid) from public, anon;
grant execute on function public.group_leaderboard(uuid) to authenticated;
