-- API-Football player data cache for Madridistas World
create table if not exists public.mw_players (
  api_player_id bigint primary key,
  name text not null,
  firstname text,
  lastname text,
  age integer,
  nationality text,
  height text,
  weight text,
  shirt_number integer,
  position text,
  photo text,
  appearances integer not null default 0,
  goals integer not null default 0,
  assists integer not null default 0,
  rating numeric(4,2),
  is_current boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.mw_players enable row level security;

drop policy if exists "Public can read player data" on public.mw_players;
create policy "Public can read player data"
on public.mw_players for select to anon, authenticated using (true);

grant select on public.mw_players to anon, authenticated;
grant select, insert, update, delete on public.mw_players to service_role;
