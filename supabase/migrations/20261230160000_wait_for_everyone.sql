-- Scrambles wait for everyone.
-- Run once in Supabase > SQL Editor as the game update goes live. Safe to run more than once. No functions need redeploying.
--
--   * Everyone in the team hits every shot. Before, a holed ball ended the hole straight away, and anyone who hadn't hit was skipped.
--   * 2 v 2: the next hole opens once both teams have finished the last one, so nobody is a hole ahead. A hole a team has already started can still be finished.
--   * Own ball is unchanged: everyone plays at their own pace. The host can still carry on without someone who hasn't played for a day.
begin;

create or replace function public.round_settle_shot(r public.rounds, p_side text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare s public.round_scores; b public.round_hits; missing int; fin int; who text; p record;
begin
  if r.kind = 'stroke' or r.status <> 'active' then return false; end if;
  select * into s from public.round_scores where round_id = r.id and side = p_side and not done order by hole limit 1;
  if s.hole is null then return false; end if;
  select count(*) into missing from public.round_players q where q.round_id = r.id and q.status = 'in' and q.team::text = p_side
     and not exists (select 1 from public.round_hits h where h.round_id = r.id and h.side = p_side and h.hole = s.hole and h.turn = s.turn and h.user_id = q.user_id);
  if missing > 0 then return false; end if;   -- everyone hits, even once a ball is in the hole
  select * into b from public.round_hits h where h.round_id = r.id and h.side = p_side and h.hole = s.hole and h.turn = s.turn
   order by h.holed desc, h.shots, h.dist, h.created_at limit 1;
  if b.user_id is null then return false; end if;
  update public.round_scores set shots = b.shots, turn = s.turn + 1, done = b.done, dist = case when b.done then 0 else b.dist end,
         state = coalesce(b.state, '{}'::jsonb) || jsonb_build_object('u', b.user_id)
   where round_id = r.id and side = p_side and hole = s.hole;
  select count(*) into fin from public.round_scores where round_id = r.id and side = p_side and done;
  select name into who from public.profiles where id = b.user_id;
  if b.done and r.kind = 'teams' and s.hole < r.holes then
    -- the next hole opens for both teams together
    if exists (select 1 from public.round_scores x where x.round_id = r.id and x.side <> p_side and x.hole = s.hole and x.done) then
      for p in select user_id from public.round_players where round_id = r.id and status = 'in' and user_id is distinct from auth.uid() loop
        perform public.round_push(p.user_id, r.id, 'Hole ' || s.hole + 1 || ' is open', 'Both teams have finished hole ' || s.hole || '.'); end loop;
    else
      for p in select user_id from public.round_players where round_id = r.id and status = 'in' and team::text <> p_side loop
        perform public.round_push(p.user_id, r.id, 'The other team is waiting for you', 'They''re in with ' || b.shots || ' on hole ' || s.hole || '.'); end loop;
    end if;
  elsif fin < r.holes then
    for p in select user_id from public.round_players where round_id = r.id and status = 'in' and team::text = p_side and user_id is distinct from auth.uid() loop
      perform public.round_push(p.user_id, r.id, 'Your shot in the scramble', case when b.done then 'Hole ' || s.hole + 1 || ' is open.' else 'You''re playing from ' || case when b.user_id = p.user_id then 'your' else who || '''s' end || ' ball.' end);
    end loop;
  end if;
  return true;
end $$;

create or replace function public.round_hit(p_round uuid, p_hole int, p_turn int, p_shots int, p_dist numeric, p_done boolean, p_holed boolean, p_state jsonb, p_shot jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds; me public.round_players; s public.round_scores; sd text; fin int; tot int; who text; p record;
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
    end if;
  end if;
  r := public.round_check(p_round);
  return public.round_json(r);
end $$;

revoke execute on function public.round_settle_shot(public.rounds, text) from public, anon, authenticated;
revoke execute on function public.round_hit(uuid, int, int, int, numeric, boolean, boolean, jsonb, jsonb) from public, anon;
grant execute on function public.round_hit(uuid, int, int, int, numeric, boolean, boolean, jsonb, jsonb) to authenticated;
commit;

notify pgrst, 'reload schema';
