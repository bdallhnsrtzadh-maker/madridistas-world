-- Madridistas World: automatic fixture and score sync
-- First deploy the sync-matches Edge Function and add the two Vault secrets
-- named mw_project_url and mw_sync_token in Supabase Dashboard > Vault.
-- Also add FOOTBALL_DATA_TOKEN and MW_SYNC_TOKEN to Edge Function secrets.
-- The MW_SYNC_TOKEN values in Edge Function secrets and Vault must match.

alter table public.mw_matches
  add column if not exists external_id text,
  add column if not exists provider text,
  add column if not exists last_synced_at timestamptz;

create unique index if not exists mw_matches_external_id_uidx
  on public.mw_matches(external_id)
  where external_id is not null;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Re-running this setup safely replaces the existing schedule.
select cron.unschedule(jobid)
from cron.job
where jobname = 'mw-sync-matches-every-30-min';

select cron.schedule(
  'mw-sync-matches-every-30-min',
  '*/30 * * * *',
  $$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'mw_project_url')
             || '/functions/v1/sync-matches',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-sync-token', (select decrypted_secret from vault.decrypted_secrets where name = 'mw_sync_token')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    ) as request_id;
  $$
);
