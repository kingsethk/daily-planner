-- Groups security test. Acts as two existing users, then ALWAYS rolls back by
-- raising an exception at the end: nothing it creates is kept. Read the
-- results in the error message.
do $$
declare
  u1 uuid; u2 uuid; e2 text; g groups; c groups; t uuid; n int; r text := ''; ok boolean; code text;
begin
  select id into u1 from auth.users order by created_at limit 1;
  select id into u2 from auth.users where id <> u1 order by created_at limit 1;
  select email into e2 from auth.users where id = u2;
  if u2 is null then raise exception 'RESULTS: need two users to test'; end if;

  -- as u1: create a private group and a club, add a task
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated', 'email', 'leader@test.test')::text, true);
  execute 'set local role authenticated';
  g := create_group('Test group', 'group', '', '#10b981');
  c := create_group('Test club', 'club', '', '#6366f1');
  insert into group_tasks (group_id, date, time, text, created_by) values (g.id, '2099-01-01', '19:00', 'Meeting', u1) returning id into t;
  r := r || ' 1.leader-created=' || (g.id is not null) || '/' || (select role from group_members where group_id = g.id and user_id = u1);
  execute 'reset role';

  -- as u2 (not a member)
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated', 'email', 'member@test.test')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from groups where id = g.id;            r := r || ' 2.outsider-sees-private=' || n;
  select count(*) into n from group_tasks where group_id = g.id; r := r || ' 3.outsider-sees-tasks=' || n;
  select count(*) into n from groups where id = c.id;            r := r || ' 4.outsider-sees-club=' || n;
  begin insert into group_members (group_id, user_id, role) values (g.id, u2, 'leader'); r := r || ' 5.self-insert=ALLOWED!';
  exception when others then r := r || ' 5.self-insert=blocked'; end;
  begin perform join_group_by_code('ZZZZZZ'); r := r || ' 6.bad-code=ALLOWED!';
  exception when others then r := r || ' 6.bad-code=blocked'; end;
  begin perform join_club(g.id); r := r || ' 7.join-private-as-club=ALLOWED!';
  exception when others then r := r || ' 7.join-private-as-club=blocked'; end;
  begin perform invite_by_email(g.id, 'member@test.test'); r := r || ' 8.outsider-invite=ALLOWED!';
  exception when others then r := r || ' 8.outsider-invite=blocked'; end;
  execute 'reset role';
  select invite_code into code from groups where id = g.id;
  execute 'set local role authenticated';
  perform join_group_by_code(lower(code));
  select count(*) into n from group_tasks where group_id = g.id; r := r || ' 9.member-sees-tasks=' || n;
  begin insert into group_tasks (group_id, date, text, created_by) values (g.id, '2099-01-02', 'Sneaky', u2); r := r || ' 10.member-add-task=ALLOWED!';
  exception when others then r := r || ' 10.member-add-task=blocked'; end;
  update group_tasks set text = 'hacked' where id = t; get diagnostics n = row_count; r := r || ' 11.member-edit-task-rows=' || n;
  delete from group_tasks where id = t; get diagnostics n = row_count;              r := r || ' 12.member-delete-task-rows=' || n;
  update group_members set role = 'leader' where group_id = g.id and user_id = u2; get diagnostics n = row_count; r := r || ' 13.member-promote-self-rows=' || n;
  begin perform set_member_role(g.id, u2, 'leader'); r := r || ' 14.member-set-role=ALLOWED!';
  exception when others then r := r || ' 14.member-set-role=blocked'; end;
  update groups set name = 'hacked' where id = g.id; get diagnostics n = row_count; r := r || ' 15.member-rename-rows=' || n;
  begin insert into group_task_done (task_id, user_id, group_id) values (t, u1, g.id); r := r || ' 16.tick-for-other=ALLOWED!';
  exception when others then r := r || ' 16.tick-for-other=blocked'; end;
  begin insert into group_task_done (task_id, user_id, group_id) values (t, u2, c.id); r := r || ' 17.tick-wrong-group=ALLOWED!';
  exception when others then r := r || ' 17.tick-wrong-group=blocked'; end;
  insert into group_task_done (task_id, user_id, group_id) values (t, u2, g.id); r := r || ' 18.tick-own=ok';
  delete from group_members where group_id = g.id and user_id = u1; get diagnostics n = row_count; r := r || ' 19.member-kick-leader-rows=' || n;
  perform join_club(c.id); select count(*) into n from group_members where group_id = c.id; r := r || ' 20.club-join-members=' || n;
  select count(*) into n from club_directory('test'); r := r || ' 21.directory-hits=' || n;
  begin execute 'select invite_code from groups limit 1'; r := r || ' 21a.member-read-code-column=ALLOWED!';
  exception when others then r := r || ' 21a.member-read-code-column=blocked'; end;
  begin perform get_invite_code(g.id); r := r || ' 21b.member-get-code=ALLOWED!';
  exception when others then r := r || ' 21b.member-get-code=blocked'; end;
  begin perform new_invite_code(); r := r || ' 22.call-new_invite_code=ALLOWED';
  exception when others then r := r || ' 22.call-new_invite_code=blocked'; end;
  execute 'reset role';

  -- as u1 (leader): sees completion, then leaves; u2 should become leader
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated', 'email', 'leader@test.test')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from group_task_done where task_id = t; r := r || ' 23.leader-sees-done=' || n;
  begin update groups set kind = 'club' where id = g.id; r := r || ' 23a.leader-change-kind=ALLOWED!';
  exception when others then r := r || ' 23a.leader-change-kind=blocked'; end;
  update groups set name = 'Renamed' where id = g.id; get diagnostics n = row_count; r := r || ' 23b.leader-rename-rows=' || n;
  r := r || ' 23c.leader-code-len=' || length(get_invite_code(g.id));
  -- invite flow: u1 makes a new group and invites u2 by email
  c := create_group('Invite test', 'group', '', '#6366f1');
  perform invite_by_email(c.id, e2);
  perform invite_by_email(c.id, 'nobody-here@example.invalid');
  select count(*) into n from group_invites; r := r || ' 23d.leader-sees-invite-rows=' || n;
  begin perform set_member_role(g.id, u1, 'member'); r := r || ' 24.demote-last-leader=ALLOWED!';
  exception when others then r := r || ' 24.demote-last-leader=blocked'; end;
  perform leave_group(g.id);
  execute 'reset role';
  select role into code from group_members where group_id = g.id and user_id = u2; r := r || ' 25.successor-role=' || coalesce(code, 'none');

  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated', 'email', 'member@test.test')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from my_invites(); r := r || ' 25a.invitee-sees-invites=' || n;
  perform respond_invite(c.id, true);
  select count(*) into n from group_members where group_id = c.id; r := r || ' 25b.after-accept-members=' || n;
  execute 'reset role';
  -- anon cannot call functions
  execute 'set local role anon';
  begin perform club_directory(''); r := r || ' 26.anon-directory=ALLOWED!';
  exception when others then r := r || ' 26.anon-directory=blocked'; end;
  execute 'reset role';

  raise exception 'RESULTS:%', r;
end $$;
