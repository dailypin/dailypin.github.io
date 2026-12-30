-- Poke someone you're waiting for in a round: one notification, telling them it's their shot.
-- Run once in Supabase > SQL Editor before the game update goes live. Safe to run more than once. No functions need redeploying.
--
--   * Only players in the round can poke, and only someone who really has a shot to take (or an invite to answer).
--   * Each player can be poked once every half hour in a round, whoever does it. Playing a shot clears it.
--   * The answer says what happened: sent, already poked (wait: minutes left), here (they have the round open), or off (no notifications turned on).
begin;

alter table public.round_players add column if not exists poked timestamptz;

create or replace function public.round_poke(p_round uuid, p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds; me public.round_players; q public.round_players; s public.round_scores; sd text; h int; who text;
begin
  select * into r from public.rounds where id = p_round for update;
  select * into me from public.round_players where round_id = p_round and user_id = uid;
  if uid is null or me.user_id is null or me.status <> 'in' then raise exception 'You''re not in this round.'; end if;
  if r.status <> 'active' then raise exception 'This round isn''t being played.'; end if;
  select * into q from public.round_players where round_id = p_round and user_id = p_user;
  if q.user_id is null or p_user = uid or q.status not in ('in', 'invited') then raise exception 'They''re not in this round.'; end if;
  sd := case when r.kind = 'stroke' then q.user_id::text else q.team::text end;
  select count(*) + 1 into h from public.round_scores where round_id = r.id and side = sd and done;
  select * into s from public.round_scores where round_id = r.id and side = sd and hole = h;
  if q.status = 'in' and (h > r.holes
     or r.kind <> 'stroke' and exists (select 1 from public.round_hits x where x.round_id = r.id and x.side = sd and x.hole = h and x.turn = coalesce(s.turn, 0) and x.user_id = q.user_id)
     or s.hole is null and h > 1 and r.kind <> 'scramble' and exists (
          select 1 from public.round_players o where o.round_id = r.id and (o.status = 'in' or r.kind = 'stroke' and o.status = 'invited')
             and case when r.kind = 'stroke' then o.user_id::text else o.team::text end <> sd
             and not exists (select 1 from public.round_scores x where x.round_id = r.id and x.side = case when r.kind = 'stroke' then o.user_id::text else o.team::text end and x.hole = h - 1 and x.done))) then
    raise exception 'They''ve had their shot.'; end if;
  if q.poked > now() - interval '30 minutes' and q.poked >= q.acted then
    return jsonb_build_object('sent', false, 'wait', ceil(extract(epoch from q.poked + interval '30 minutes' - now()) / 60)); end if;
  if not exists (select 1 from public.push_subs where user_id = p_user) then return jsonb_build_object('sent', false, 'off', true); end if;
  if q.seen > now() - interval '12 seconds' then return jsonb_build_object('sent', false, 'here', true); end if;
  update public.round_players set poked = now() where round_id = r.id and user_id = p_user;
  select name into who from public.profiles where id = uid;
  perform public.round_push(p_user, r.id, who || ' poked you', case when q.status = 'invited' then 'They''re waiting for you to join the round.' else 'It''s your shot on hole ' || h || '. They''re waiting for you.' end);
  return jsonb_build_object('sent', true);
end $$;

revoke execute on function public.round_poke(uuid, uuid) from public, anon;
grant execute on function public.round_poke(uuid, uuid) to authenticated;
commit;

notify pgrst, 'reload schema';
