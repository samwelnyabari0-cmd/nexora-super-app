-- Split the football-data.org sync into bounded tasks so one Edge Function
-- invocation never tries to make 18 rate-limited provider requests.
DO $$
DECLARE
  football_job_id bigint;
BEGIN
  SELECT jobid INTO football_job_id
  FROM cron.job
  WHERE jobname = 'nexora-arena-football-sync'
  LIMIT 1;

  IF football_job_id IS NOT NULL THEN
    PERFORM cron.alter_job(
      job_id := football_job_id,
      schedule := '0 * * * *',
      command := $job$
        select net.http_post(
          url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/football-data-sync',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'apikey',(select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key'),
            'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'arena_football_sync_secret')
          ),
          body := '{"task":"matches"}'::jsonb,
          timeout_milliseconds := 120000
        ) as request_id;
      $job$,
      database := current_database(),
      username := current_user,
      active := true
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'nexora-arena-football-standings-sync') THEN
    PERFORM cron.schedule(
      'nexora-arena-football-standings-sync',
      '10 */6 * * *',
      $job$
        select net.http_post(
          url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/football-data-sync',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'apikey',(select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key'),
            'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'arena_football_sync_secret')
          ),
          body := '{"task":"standings"}'::jsonb,
          timeout_milliseconds := 120000
        ) as request_id;
      $job$
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'nexora-arena-football-scorers-sync') THEN
    PERFORM cron.schedule(
      'nexora-arena-football-scorers-sync',
      '30 2 * * *',
      $job$
        select net.http_post(
          url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/football-data-sync',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'apikey',(select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key'),
            'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'arena_football_sync_secret')
          ),
          body := '{"task":"scorers"}'::jsonb,
          timeout_milliseconds := 120000
        ) as request_id;
      $job$
    );
  END IF;
END $$;
