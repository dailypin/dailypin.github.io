-- Evening reminder: pg_cron calls the daily-reminder Edge Function at 18:00 UTC
-- (6pm UK in winter, 7pm in summer). The pin changes at midnight UTC.
-- The VAPID keys and the cron secret live in Vault under these names:
--   reminder_vapid_public, reminder_vapid_private, reminder_cron_secret
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Only the Edge Function (service role) can read the keys.
create or replace function public.reminder_keys()
returns json language sql security definer set search_path = '' as $$
  select json_build_object(
    'pub',  (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_vapid_public'),
    'priv', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_vapid_private'),
    'cron', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret'));
$$;
revoke execute on function public.reminder_keys() from public, anon, authenticated;
grant execute on function public.reminder_keys() to service_role;

select cron.unschedule('daily-pin-reminder') where exists (select 1 from cron.job where jobname = 'daily-pin-reminder');
select cron.schedule('daily-pin-reminder', '0 18 * * *', $$
  select net.http_post(
    url := 'https://idmenfeehvygqzdbmwxc.supabase.co/functions/v1/daily-reminder',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
$$);
