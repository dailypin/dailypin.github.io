-- Shot record: each score keeps a small record of how the shot was played (aim, height and spin settings,
-- curve, and a thinned copy of the ball's path), so replays and breakdowns of anyone's shot match what
-- actually happened, bounces and spin back included. It's for show only: ranking still uses distance.
-- Older scores have no record and the game rebuilds them from carry and finish, as before.
-- Safe to run before the game update: until the game sends a record, the column just stays empty.

alter table public.scores add column if not exists shot jsonb;

drop function if exists public.submit_shot(uuid, numeric, text, numeric, numeric, numeric, boolean);
create or replace function public.submit_shot(p_token uuid, p_distance numeric, p_club text, p_carry numeric, p_long numeric, p_side numeric,
                                              p_water boolean default false, p_shot jsonb default null)
returns public.scores language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := (now() at time zone 'utc')::date; r public.scores;
  -- keep only a small JSON object; anything else is dropped rather than refusing the score
  rec jsonb := case when p_shot is not null and jsonb_typeof(p_shot) = 'object' and octet_length(p_shot::text) <= 8000 then p_shot end;
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from public.shot_tokens where user_id = uid and day = d and token = p_token;
  if not found then raise exception 'shot already used'; end if;
  if p_distance is null or p_distance < 0 or p_distance >= 400 then raise exception 'bad distance'; end if;
  update public.scores set distance = round(p_distance, 2), club = left(p_club, 12), carry = p_carry, long = p_long, side = p_side,
         water = coalesce(p_water, false), shot = rec, retake_started = null
   where user_id = uid and day = d
     and ((distance is null and created_at > now() - interval '10 minutes')
          or retake_started > now() - interval '10 minutes')
   returning * into r;
  if r.id is null then raise exception 'shot expired'; end if;
  if r.distance < 0.6 and not r.water then update public.profiles set mulligans = mulligans + 1 where id = uid; end if;
  return r;
end $$;
revoke execute on function public.submit_shot(uuid, numeric, text, numeric, numeric, numeric, boolean, jsonb) from public, anon;
grant execute on function public.submit_shot(uuid, numeric, text, numeric, numeric, numeric, boolean, jsonb) to authenticated;

-- make PostgREST see the new argument straight away
notify pgrst, 'reload schema';
