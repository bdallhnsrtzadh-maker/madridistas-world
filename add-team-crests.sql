-- Add official club crests to synced match records.
alter table public.mw_matches
  add column if not exists real_team_crest text,
  add column if not exists opponent_crest text;
