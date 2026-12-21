-- Privacy fixes.
--  1. Comments and photos on the open daily shot are switched off, as children play and anyone can sign up.
--     They still work inside leagues, which need a code to join. Open comments are hidden, not deleted.
--  2. The IP address and device details on a login are cleared 7 days after it was last used (players stay signed in).
--  3. A list of changed usernames, so someone typing the old one can be told the new one. Nobody can read the list
--     itself, and a row goes when its player deletes their account, or after 90 days.

update public.app_config set open_social = false;

create table if not exists public.renamed_players (
  old_name text primary key check (old_name = lower(old_name)),
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists renamed_players_user on public.renamed_players (user_id);
alter table public.renamed_players enable row level security;
revoke all on public.renamed_players from public, anon, authenticated;

-- the sign-in screen asks this only when there's no account with the name typed
create or replace function public.renamed_to(p_name text)
returns text language sql stable security definer set search_path = '' as $$
  select p.name from public.renamed_players r join public.profiles p on p.id = r.user_id
   where r.old_name = lower(p_name) and r.created_at > now() - interval '90 days';
$$;
revoke execute on function public.renamed_to(text) from public;
grant execute on function public.renamed_to(text) to anon, authenticated;

create or replace function public.privacy_cleanup()
returns void language sql security definer set search_path = '' as $$
  update auth.sessions set ip = null, user_agent = null
   where (ip is not null or user_agent is not null)
     and coalesce(refreshed_at at time zone 'utc', created_at) < now() - interval '7 days';
  delete from public.renamed_players where created_at < now() - interval '90 days';
$$;
revoke execute on function public.privacy_cleanup() from public, anon, authenticated;

select cron.schedule('privacy-cleanup', '23 3 * * *', 'select public.privacy_cleanup()');
