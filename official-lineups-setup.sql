-- Official Real Madrid match lineups (API-Football)
alter table public.mw_matches
  add column if not exists api_football_fixture_id bigint,
  add column if not exists official_lineups jsonb,
  add column if not exists lineups_checked_at timestamptz,
  add column if not exists lineups_status text;
