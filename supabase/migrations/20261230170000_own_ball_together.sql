-- Own ball rounds go hole by hole, together.
-- Run once in Supabase > SQL Editor as the game update goes live, after 20261230160000_wait_for_everyone.sql. Safe to run more than once. No functions need redeploying.
--
--   * The next hole opens once everyone in the round has finished the last one. Someone who hasn't answered their invite counts too: the host can carry on without them.
--   * A hole you've already started can still be finished.
begin;

create or replace function public.round_hit(p_round uuid, p_hole int, p_turn int, p_shots int, p_dist numeric, p_done boolean, p_holed boolean, p_state jsonb, p_shot jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds; me public.round_players; s public.round_scores; sd text; behind int; fin int; tot int; who text; p record;
begin
  select * into r from public.rounds where id = p_round for update;
  select * into me from public.round_players where round_id = p_round and user_id = uid;
  if me.user_id is null then raise exception 'That round isn''t there any more.'; end if;
  sd := case when r.kind = 'stroke' then uid::text else me.team::text end;
  -- sent twice (no signal the first time): nothing to do
  if exists (select 1 from public.round_hits where round_id = r.id and side = sd and hole = p_hole and turn = p_turn and user_id = uid) then return public.round_json(r); end if;
  if r.status = 'open' then raise exception 'It starts once everyone has answered.'; end if;
  if r.status <> 'active' then raise exception 'This round is over.'; end if;
  if me.status <> 'in' then raise exception 'You''re not in this round.'; end if;
  if p_hole is null or p_hole < 1 or p_hole > r.holes then raise exception 'There''s no such hole.'; end if;
  if (select count(*) from public.round_scores where round_id = r.id and side = sd and done and hole < p_hole) < p_hole - 1 then raise exception 'Finish the hole before first.'; end if;
  -- 2 v 2: a new hole opens once both teams have finished the one before. One you've already started can always be finished
  if r.kind = 'teams' and p_hole > 1 and not exists (select 1 from public.round_scores where round_id = r.id and side = sd and hole = p_hole)
     and exists (select 1 from public.round_players q where q.round_id = r.id and q.status = 'in' and q.team <> me.team)
     and not exists (select 1 from public.round_scores where round_id = r.id and side <> sd and hole = p_hole - 1 and done) then
    raise exception 'That hole opens when both teams have finished the last one.'; end if;
  -- own ball: the same, for every player who's in or still has to answer
  if r.kind = 'stroke' and p_hole > 1 and not exists (select 1 from public.round_scores where round_id = r.id and side = sd and hole = p_hole)
     and exists (select 1 from public.round_players q where q.round_id = r.id and q.status in ('in', 'invited') and q.user_id <> uid
                  and not exists (select 1 from public.round_scores x where x.round_id = r.id and x.side = q.user_id::text and x.hole = p_hole - 1 and x.done)) then
    raise exception 'That hole opens when everyone has finished the last one.'; end if;
  insert into public.round_scores (round_id, side, hole) values (r.id, sd, p_hole) on conflict do nothing;
  select * into s from public.round_scores where round_id = r.id and side = sd and hole = p_hole;
  if s.done then raise exception 'That hole is finished.'; end if;
  if p_turn is distinct from s.turn::int then raise exception 'That shot has already been taken.'; end if;
  if p_shots is null or p_done is null or p_holed is null or p_shots <= s.shots or p_shots > s.shots + 5 or p_shots > 20 or p_dist is null or not (p_dist >= 0 and p_dist < 2000)
     or p_holed and not p_done or p_turn > 19 or octet_length(coalesce(p_state, '{}'::jsonb)::text) > 600 then raise exception 'That shot doesn''t look right.'; end if;
  insert into public.round_hits (round_id, side, hole, turn, user_id, shots, done, holed, dist, state, shot)
    values (r.id, sd, p_hole, p_turn, uid, p_shots, p_done, p_holed, case when p_done then 0 else p_dist end, p_state,
            case when p_shot is not null and jsonb_typeof(p_shot) = 'object' and octet_length(p_shot::text) <= 6000 then p_shot end);
  update public.round_players set acted = now(), seen = now() where round_id = r.id and user_id = uid;
  update public.rounds set updated_at = now() where id = r.id returning * into r;
  if r.kind = 'stroke' then
    update public.round_scores set shots = p_shots, turn = p_turn + 1, done = p_done, dist = case when p_done then 0 else p_dist end, state = p_state
     where round_id = r.id and side = sd and hole = p_hole;
    select count(*), sum(shots) into fin, tot from public.round_scores where round_id = r.id and side = sd and done;
    if p_done and fin = r.holes then
      select name into who from public.profiles where id = uid;
      for p in select user_id from public.round_players q where q.round_id = r.id and q.status = 'in' and q.user_id <> uid
                 and (select count(*) from public.round_scores x where x.round_id = r.id and x.side = q.user_id::text and x.done) < r.holes loop
        perform public.round_push(p.user_id, r.id, who || ' is in with ' || tot, 'Can you beat it?'); end loop;
    elsif p_done then
      -- the last one in opens the next hole for the others. When only one is left, they hear that everyone's waiting
      select count(*) into behind from public.round_players q where q.round_id = r.id and q.status in ('in', 'invited')
         and not exists (select 1 from public.round_scores x where x.round_id = r.id and x.side = q.user_id::text and x.hole = p_hole and x.done);
      if behind = 0 then
        for p in select user_id from public.round_players q where q.round_id = r.id and q.status = 'in' and q.user_id <> uid
                   and not exists (select 1 from public.round_scores x where x.round_id = r.id and x.side = q.user_id::text and x.hole = p_hole + 1) loop
          perform public.round_push(p.user_id, r.id, 'Hole ' || p_hole + 1 || ' is open', 'Everyone has finished hole ' || p_hole || '.'); end loop;
      elsif behind = 1 then
        for p in select user_id from public.round_players q where q.round_id = r.id and q.status = 'in'
                   and not exists (select 1 from public.round_scores x where x.round_id = r.id and x.side = q.user_id::text and x.hole = p_hole and x.done) loop
          perform public.round_push(p.user_id, r.id, 'You''re the last to finish hole ' || p_hole, 'The next hole opens when you''re in.'); end loop;
      end if;
    end if;
  end if;
  r := public.round_check(p_round);
  return public.round_json(r);
end $$;

revoke execute on function public.round_hit(uuid, int, int, int, numeric, boolean, boolean, jsonb, jsonb) from public, anon;
grant execute on function public.round_hit(uuid, int, int, int, numeric, boolean, boolean, jsonb, jsonb) to authenticated;
commit;

notify pgrst, 'reload schema';
