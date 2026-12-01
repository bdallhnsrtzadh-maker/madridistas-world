-- Track profile enrichment attempts so each sync processes a small new batch.
alter table public.mw_players
add column if not exists profile_checked_at timestamptz;
