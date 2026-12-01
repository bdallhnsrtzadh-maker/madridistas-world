-- Additional SofaScore season metrics for Madridistas World
alter table public.mw_players
  add column if not exists minutes_played integer,
  add column if not exists expected_goals numeric(7,3),
  add column if not exists total_shots integer,
  add column if not exists accurate_passes_percentage numeric(6,2),
  add column if not exists tackles integer,
  add column if not exists big_chances_created integer,
  add column if not exists season_stats_source text,
  add column if not exists season_stats_updated_at timestamptz;

grant select on public.mw_players to anon, authenticated;
grant select, insert, update, delete on public.mw_players to service_role;
