-- Water hazards: a shot that finishes in the pond is marked water = true.
-- It shows as "In the water" and sits at the bottom of the day's leaderboard.
alter table public.scores add column if not exists water boolean not null default false;

drop function if exists public.submit_shot(uuid, numeric, text, numeric, numeric, numeric);
create or replace function public.submit_shot(p_token uuid, p_distance numeric, p_club text, p_carry numeric, p_long numeric, p_side numeric, p_water boolean default false)
returns public.scores language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := (now() at time zone 'utc')::date; r public.scores;
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from public.shot_tokens where user_id = uid and day = d and token = p_token;
  if not found then raise exception 'shot already used'; end if;
  if p_distance is null or p_distance < 0 or p_distance >= 400 then raise exception 'bad distance'; end if;
  update public.scores set distance = round(p_distance, 2), club = left(p_club, 12), carry = p_carry, long = p_long, side = p_side,
         water = coalesce(p_water, false), retake_started = null
   where user_id = uid and day = d
     and ((distance is null and created_at > now() - interval '10 minutes')
          or retake_started > now() - interval '10 minutes')
   returning * into r;
  if r.id is null then raise exception 'shot expired'; end if;
  if r.distance < 0.6 and not r.water then update public.profiles set mulligans = mulligans + 1 where id = uid; end if;
  return r;
end $$;
revoke execute on function public.submit_shot(uuid, numeric, text, numeric, numeric, numeric, boolean) from public, anon;
grant execute on function public.submit_shot(uuid, numeric, text, numeric, numeric, numeric, boolean) to authenticated;
