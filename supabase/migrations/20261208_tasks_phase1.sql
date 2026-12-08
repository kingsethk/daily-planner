-- Phase 1 task fields: priority, description, subtasks and linked repeat series.
-- Safe to run more than once. Only adds columns and an index; never drops
-- tables, columns or data. Existing rows get the defaults below.
--
-- Until this runs, the app keeps working: saves that hit an unknown column
-- are retried without the new fields (see runOp in js/db.js).

alter table tasks add column if not exists priority text not null default 'medium'
  check (priority in ('high', 'medium', 'low'));
alter table tasks add column if not exists description text not null default '';
alter table tasks add column if not exists subtasks jsonb not null default '[]'::jsonb;
-- All occurrences of one repeating task share a series_id.
alter table tasks add column if not exists series_id uuid;
-- How the series repeats: daily, weekly (on recur_days), monthly, or 'ended'
-- once "delete this and all future" stopped it.
alter table tasks add column if not exists recur_freq text
  check (recur_freq is null or recur_freq in ('daily', 'weekly', 'monthly', 'ended'));

-- Last date a repeating series has been generated through (YYYY-MM-DD). New
-- occurrences are only added after it, so deleted dates never come back.
alter table tasks add column if not exists series_until text;
create index if not exists tasks_user_series_idx on tasks (user_id, series_id);
