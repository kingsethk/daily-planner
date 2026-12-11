-- Rollback-only security test for 20261211_subscriptions.sql.
-- Acts as the first two accounts. Always ends in an error on purpose, so nothing is kept.
-- Expected: 1.own-plan=1 2.others-plan=0 3.self-insert=blocked 4.self-upgrade=blocked
--           5.delete=blocked 6.stripe-ids=blocked 7.anon=blocked
do $$
declare u1 uuid; u2 uuid; n int; res text := '';
begin
  select id into u1 from auth.users order by created_at limit 1;
  select id into u2 from auth.users where id <> u1 order by created_at limit 1;
  insert into public.subscriptions (user_id, status) values (u1, 'canceled') on conflict (user_id) do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(user_id) into n from subscriptions; res := res || '1.own-plan=' || n || ' ';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(user_id) into n from subscriptions where user_id = u1; res := res || '2.others-plan=' || n || ' ';
  begin insert into subscriptions (user_id, status) values (u2, 'active'); res := res || '3.self-insert=ALLOWED ';
  exception when others then res := res || '3.self-insert=blocked '; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin update subscriptions set status = 'active' where user_id = u1; res := res || '4.self-upgrade=ALLOWED ';
  exception when others then res := res || '4.self-upgrade=blocked '; end;
  begin delete from subscriptions where user_id = u1; res := res || '5.delete=ALLOWED ';
  exception when others then res := res || '5.delete=blocked '; end;
  begin perform stripe_customer_id from subscriptions; res := res || '6.stripe-ids=ALLOWED ';
  exception when others then res := res || '6.stripe-ids=blocked '; end;
  reset role;

  set local role anon;
  begin perform user_id from subscriptions; res := res || '7.anon=ALLOWED ';
  exception when others then res := res || '7.anon=blocked '; end;
  reset role;
  raise exception 'RESULTS: %', res;
end $$;
