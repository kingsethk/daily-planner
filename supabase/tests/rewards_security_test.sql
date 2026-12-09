-- Rollback-only security test for 20261210_rewards.sql.
-- Acts as the first two accounts, checks who can see and change what,
-- then raises an exception so every change is rolled back.
do $$
declare
  u1 uuid; u2 uuid; gid uuid; n int; res text := ''; ok boolean;
begin
  select id into u1 from auth.users order by created_at limit 1;
  select id into u2 from auth.users where id <> u1 order by created_at limit 1;
  if u2 is null then raise exception 'Need two accounts to run this test'; end if;

  -- As u1: write own row, try to write u2's row
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into user_stats (user_id, xp, week_xp, week_start) values (u1, 120, 40, current_date)
    on conflict (user_id) do update set xp = 120;
  res := res || '1.own-insert=ok ';
  begin
    insert into user_stats (user_id, xp) values (u2, 999999);
    res := res || '2.insert-for-other=ALLOWED ';
  exception when others then res := res || '2.insert-for-other=blocked '; end;
  select count(*) into n from user_stats; res := res || '3.rows-visible=' || n || ' ';
  begin
    update user_stats set xp = -5 where user_id = u1;
    res := res || '4.negative-xp=ALLOWED ';
  exception when others then res := res || '4.negative-xp=blocked '; end;
  select (create_group('RW test', 'group', '', '#D9663A')).id into gid;
  select count(*) into n from group_leaderboard(gid); res := res || '5.board-rows-own-group=' || n || ' ';
  reset role;

  -- As u2: can't see u1's row, can't change it, can't read the board of a group they're not in
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from user_stats where user_id = u1; res := res || '6.other-row-visible=' || n || ' ';
  update user_stats set xp = 0 where user_id = u1; get diagnostics n = row_count; res := res || '7.other-row-update=' || n || ' ';
  delete from user_stats where user_id = u1; get diagnostics n = row_count; res := res || '8.other-row-delete=' || n || ' ';
  select count(*) into n from group_leaderboard(gid); res := res || '9.outsider-board-rows=' || n || ' ';
  reset role;

  -- Anonymous visitors get nothing
  set local role anon;
  begin
    perform 1 from user_stats limit 1;
    res := res || '10.anon-table=ALLOWED ';
  exception when others then res := res || '10.anon-table=blocked '; end;
  begin
    perform 1 from group_leaderboard(gid);
    res := res || '11.anon-board=ALLOWED';
  exception when others then res := res || '11.anon-board=blocked'; end;
  reset role;

  raise exception 'RESULTS: %', res;
end $$;
-- Expected: 1 ok, 2 blocked, 3 rows-visible=1, 4 blocked, 5 board-rows=1,
-- 6 = 0, 7 = 0, 8 = 0, 9 = 0, 10 blocked, 11 blocked
