-- Adds the missing UPDATE policy on calendar_tokens so a signed-in user can
-- update (and upsert) their own calendar token row.
-- Safe to run more than once. Does not drop any table or data.

alter table calendar_tokens enable row level security;

drop policy if exists "Users can update own token" on calendar_tokens;
create policy "Users can update own token" on calendar_tokens
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
