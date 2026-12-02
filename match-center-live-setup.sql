-- Match Centre cache fields (API-Football)
alter table public.mw_matches
  add column if not exists live_fixture jsonb,
  add column if not exists live_events jsonb,
  add column if not exists live_checked_at timestamptz;
