-- =========================================================
-- Phase 2: groups and clubs
-- Additive only: new tables, policies and functions. Nothing existing changes.
-- Safe to run more than once.
--
-- Rules:
--   * A group is private: join with the invite code/link, or accept a leader's email invite.
--   * A club is public: anyone signed in can find it and join.
--   * Everyone in a group/club sees its tasks. Only leaders add, edit or remove them.
--   * Each member ticks tasks off for themselves (group_task_done).
--   * Only leaders can see the invite code. Leaders can edit name, description, color.
-- =========================================================

-- ── TABLES ────────────────────────────────────────────────
create table if not exists groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null default 'group' check (kind in ('group', 'club')),
  description text not null default '' check (char_length(description) <= 500),
  color text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  invite_code text not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now()
);

create table if not exists group_members (
  group_id uuid not null references groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('leader', 'member')),
  display_name text not null default '',
  joined_at timestamptz default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user_idx on group_members (user_id);

create table if not exists group_tasks (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  time text check (time is null or time ~ '^\d{2}:\d{2}$'),
  text text not null check (char_length(btrim(text)) between 1 and 300),
  description text not null default '' check (char_length(description) <= 2000),
  priority text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now()
);
create index if not exists group_tasks_group_date_idx on group_tasks (group_id, date);

create table if not exists group_task_done (
  task_id uuid not null references group_tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid not null references groups(id) on delete cascade,
  done_at timestamptz default now(),
  primary key (task_id, user_id)
);
create index if not exists group_task_done_user_idx on group_task_done (user_id);

-- Email invites wait for the invited person to accept (nobody is added without consent).
create table if not exists group_invites (
  group_id uuid not null references groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now(),
  primary key (group_id, user_id)
);
create index if not exists group_invites_user_idx on group_invites (user_id);

-- ── HELPERS (security definer so policies don't recurse) ──
create or replace function is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from group_members where group_id = gid and user_id = auth.uid());
$$;

create or replace function is_group_leader(gid uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from group_members where group_id = gid and user_id = auth.uid() and role = 'leader');
$$;

-- Name shown to other members: the part of the email before the @.
create or replace function my_display_name() returns text
language sql stable set search_path = public, pg_temp as $$
  select coalesce(nullif(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), ''), 'member');
$$;

create or replace function new_invite_code() returns text
language plpgsql volatile set search_path = public, pg_temp as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    exit when not exists (select 1 from groups where invite_code = code);
  end loop;
  return code;
end;
$$;

-- ── ROW LEVEL SECURITY ────────────────────────────────────
alter table groups enable row level security;
alter table group_members enable row level security;
alter table group_tasks enable row level security;
alter table group_task_done enable row level security;
alter table group_invites enable row level security;

-- Column access on groups: the invite code is readable only through
-- get_invite_code() (leaders), and leaders may change only name/description/color.
revoke select, insert, update on groups from anon, authenticated;
grant select (id, name, kind, description, color, created_by, created_at) on groups to authenticated;
grant update (name, description, color) on groups to authenticated;

-- groups: members see their groups; everyone signed in sees clubs.
-- Created only through create_group(); leaders edit and delete.
drop policy if exists "See own groups and all clubs" on groups;
create policy "See own groups and all clubs" on groups for select to authenticated
  using (is_group_member(id) or kind = 'club');
drop policy if exists "Leaders edit group" on groups;
create policy "Leaders edit group" on groups for update to authenticated
  using (is_group_leader(id)) with check (is_group_leader(id));
drop policy if exists "Leaders delete group" on groups;
create policy "Leaders delete group" on groups for delete to authenticated
  using (is_group_leader(id));

-- group_members: members see each other. Joining, role changes and leaving go
-- through the functions below; leaders can remove other members directly.
drop policy if exists "Members see members" on group_members;
create policy "Members see members" on group_members for select to authenticated
  using (is_group_member(group_id));
drop policy if exists "Leaders remove members" on group_members;
create policy "Leaders remove members" on group_members for delete to authenticated
  using (is_group_leader(group_id) and user_id <> auth.uid());

-- group_tasks: members read, leaders write.
drop policy if exists "Members see group tasks" on group_tasks;
create policy "Members see group tasks" on group_tasks for select to authenticated
  using (is_group_member(group_id));
drop policy if exists "Leaders add group tasks" on group_tasks;
create policy "Leaders add group tasks" on group_tasks for insert to authenticated
  with check (is_group_leader(group_id) and created_by = auth.uid());
drop policy if exists "Leaders edit group tasks" on group_tasks;
create policy "Leaders edit group tasks" on group_tasks for update to authenticated
  using (is_group_leader(group_id)) with check (is_group_leader(group_id));
drop policy if exists "Leaders delete group tasks" on group_tasks;
create policy "Leaders delete group tasks" on group_tasks for delete to authenticated
  using (is_group_leader(group_id));

-- group_task_done: each member ticks off their own; members see who's done.
drop policy if exists "Members see completions" on group_task_done;
create policy "Members see completions" on group_task_done for select to authenticated
  using (is_group_member(group_id));
drop policy if exists "Members tick off own" on group_task_done;
create policy "Members tick off own" on group_task_done for insert to authenticated
  with check (
    user_id = auth.uid() and is_group_member(group_id)
    and exists (select 1 from group_tasks t where t.id = task_id and t.group_id = group_task_done.group_id)
  );
drop policy if exists "Members untick own" on group_task_done;
create policy "Members untick own" on group_task_done for delete to authenticated
  using (user_id = auth.uid());

-- group_invites: only the invited person sees (and can decline) their invites.
drop policy if exists "See own invites" on group_invites;
create policy "See own invites" on group_invites for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Decline own invites" on group_invites;
create policy "Decline own invites" on group_invites for delete to authenticated
  using (user_id = auth.uid());

-- ── ACTIONS ───────────────────────────────────────────────
create or replace function create_group(p_name text, p_kind text, p_description text default '', p_color text default '#6366f1')
returns groups language plpgsql security definer set search_path = public, pg_temp as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into groups (name, kind, description, color, invite_code, created_by)
  values (btrim(p_name), coalesce(p_kind, 'group'), coalesce(p_description, ''), coalesce(p_color, '#6366f1'), new_invite_code(), auth.uid())
  returning * into g;
  insert into group_members (group_id, user_id, role, display_name) values (g.id, auth.uid(), 'leader', my_display_name());
  return g;
end;
$$;

-- Join with an invite code (works for groups and clubs). Returns the group id.
create or replace function join_group_by_code(p_code text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into gid from groups where invite_code = upper(btrim(p_code));
  if gid is null then raise exception 'No group has that code'; end if;
  insert into group_members (group_id, user_id, role, display_name) values (gid, auth.uid(), 'member', my_display_name())
  on conflict (group_id, user_id) do nothing;
  return gid;
end;
$$;

-- Join a public club without a code.
create or replace function join_club(p_group_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not exists (select 1 from groups where id = p_group_id and kind = 'club') then raise exception 'Not a public club'; end if;
  insert into group_members (group_id, user_id, role, display_name) values (p_group_id, auth.uid(), 'member', my_display_name())
  on conflict (group_id, user_id) do nothing;
  return p_group_id;
end;
$$;

-- Leader invites someone by email. Same (empty) answer whether or not the
-- email has an account, so it can't be used to look people up.
create or replace function invite_by_email(p_group_id uuid, p_email text)
returns void language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare uid uuid;
begin
  if not is_group_leader(p_group_id) then raise exception 'Only leaders can invite'; end if;
  select id into uid from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
  if uid is null or exists (select 1 from group_members where group_id = p_group_id and user_id = uid) then return; end if;
  insert into group_invites (group_id, user_id, invited_by) values (p_group_id, uid, auth.uid())
  on conflict (group_id, user_id) do nothing;
end;
$$;

-- Invites waiting for me (I can't see a private group's row until I join).
create or replace function my_invites()
returns table (group_id uuid, name text, kind text, color text, invited_by_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select g.id, g.name, g.kind, g.color,
         coalesce((select m.display_name from group_members m where m.group_id = g.id and m.user_id = i.invited_by), 'a leader')
  from group_invites i join groups g on g.id = i.group_id
  where i.user_id = auth.uid()
  order by i.created_at desc;
$$;

create or replace function respond_invite(p_group_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from group_invites where group_id = p_group_id and user_id = auth.uid();
  get diagnostics n = row_count;
  if n > 0 and p_accept then
    insert into group_members (group_id, user_id, role, display_name) values (p_group_id, auth.uid(), 'member', my_display_name())
    on conflict (group_id, user_id) do nothing;
  end if;
end;
$$;

create or replace function get_invite_code(p_group_id uuid)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not is_group_leader(p_group_id) then raise exception 'Only leaders can see the invite code'; end if;
  return (select invite_code from groups where id = p_group_id);
end;
$$;

-- Leader makes someone a leader or a member. The last leader can't step down this way.
create or replace function set_member_role(p_group_id uuid, p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_group_leader(p_group_id) then raise exception 'Only leaders can change roles'; end if;
  if p_role not in ('leader', 'member') then raise exception 'Bad role'; end if;
  perform 1 from groups where id = p_group_id for update; -- one role change/leave at a time per group
  if p_role = 'member' and (select count(*) from group_members where group_id = p_group_id and role = 'leader') <= 1
     and exists (select 1 from group_members where group_id = p_group_id and user_id = p_user_id and role = 'leader') then
    raise exception 'A group needs at least one leader';
  end if;
  update group_members set role = p_role where group_id = p_group_id and user_id = p_user_id;
end;
$$;

-- Leave. If the last leader leaves, the longest-standing member becomes leader;
-- if nobody is left, the group and its tasks are removed.
create or replace function leave_group(p_group_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  perform 1 from groups where id = p_group_id for update; -- one role change/leave at a time per group
  delete from group_members where group_id = p_group_id and user_id = auth.uid();
  if not exists (select 1 from group_members where group_id = p_group_id) then
    delete from groups where id = p_group_id;
  elsif not exists (select 1 from group_members where group_id = p_group_id and role = 'leader') then
    update group_members set role = 'leader'
    where group_id = p_group_id
      and user_id = (select user_id from group_members where group_id = p_group_id order by joined_at, user_id limit 1);
  end if;
end;
$$;

create or replace function regenerate_invite_code(p_group_id uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare code text;
begin
  if not is_group_leader(p_group_id) then raise exception 'Only leaders can change the code'; end if;
  code := new_invite_code();
  update groups set invite_code = code where id = p_group_id;
  return code;
end;
$$;

-- Public club list with member counts (members of a club you haven't joined aren't visible otherwise).
create or replace function club_directory(p_query text default '')
returns table (id uuid, name text, description text, color text, member_count bigint, is_member boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select g.id, g.name, g.description, g.color,
         (select count(*) from group_members m where m.group_id = g.id),
         exists (select 1 from group_members m where m.group_id = g.id and m.user_id = auth.uid())
  from groups g
  where g.kind = 'club' and auth.uid() is not null
    and (coalesce(p_query, '') = '' or g.name ilike '%' || replace(replace(p_query, '%', ''), '_', '') || '%')
  order by 5 desc, g.name
  limit 50;
$$;

-- Only signed-in users may call these.
-- Only signed-in users may call these.
revoke execute on function is_group_member(uuid), is_group_leader(uuid), my_display_name(), new_invite_code(),
  create_group(text, text, text, text), join_group_by_code(text), join_club(uuid), invite_by_email(uuid, text),
  my_invites(), respond_invite(uuid, boolean), get_invite_code(uuid),
  set_member_role(uuid, uuid, text), leave_group(uuid), regenerate_invite_code(uuid), club_directory(text)
  from public, anon, authenticated;
grant execute on function is_group_member(uuid), is_group_leader(uuid), my_display_name(),
  create_group(text, text, text, text), join_group_by_code(text), join_club(uuid), invite_by_email(uuid, text),
  my_invites(), respond_invite(uuid, boolean), get_invite_code(uuid),
  set_member_role(uuid, uuid, text), leave_group(uuid), regenerate_invite_code(uuid), club_directory(text)
  to authenticated;
