-- 1v1 matches, two changes:
--   1. Play in step, one hole at a time, instead of three. The next hole opens once both players have finished the last one, and
--      each finished hole sends the other player a notification (it was every third hole).
--   2. Watch a friend's shots. Each shot is kept as a small record of the ball's path (about 1 KB).
--
-- Run this after the game update is live: an older page would let someone start a hole that the database then refuses.
-- Until it's run, the game still holds players to one hole at a time, but notifications come every third hole and there are no replays.
-- Safe to run more than once. No existing data is changed, and no functions need redeploying.

create or replace function public.match_respond(p_match uuid, p_yes boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.matches; me text;
begin
  select * into m from public.matches where id = p_match and uid in (challenger, opponent) for update;
  if m.id is null then raise exception 'That match isn''t there any more.'; end if;
  if m.status <> 'pending' then return public.match_json(m); end if;
  if uid = m.challenger and p_yes is not false then raise exception 'They need to accept it.'; end if;
  update public.matches set status = case when uid = m.challenger then 'cancelled' when p_yes then 'active' else 'declined' end, updated_at = now()
   where id = m.id returning * into m;
  select name into me from public.profiles where id = uid;
  if m.status = 'active' then
    perform public.match_push(m.challenger, m.id, me || ' accepted', case when m.holes = 1 then 'You tee off first.' else 'Hole 1 is open.' end);
  elsif m.status = 'declined' then
    perform public.match_push(m.challenger, m.id, me || ' said no this time', 'Challenge someone else?');
  end if;
  return public.match_json(m);
end $$;

-- save a shot: the same as before, apart from when holes open and what's sent
create or replace function public.match_shot(p_match uuid, p_hole int, p_from int, p_shots int, p_dist numeric, p_done boolean, p_state jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.matches; r public.match_scores; other uuid; me text; them text; mine int; theirs int;
begin
  select * into m from public.matches where id = p_match and uid in (challenger, opponent) for update;
  if m.id is null then raise exception 'That match isn''t there any more.'; end if;
  select * into r from public.match_scores where match_id = m.id and user_id = uid and hole = p_hole;
  if r.shots = p_shots and r.done = p_done and r.state is not distinct from p_state then return public.match_json(m); end if;
  if m.status <> 'active' then raise exception 'This match is over.'; end if;
  if p_hole is null or p_hole < 1 or p_hole > m.holes then raise exception 'There''s no such hole.'; end if;
  if r.done then raise exception 'You''ve already finished that hole.'; end if;
  if p_from is distinct from coalesce(r.shots, 0)::int then raise exception 'That shot has already been taken.'; end if;
  if p_shots is null or p_done is null or p_shots <= p_from or p_shots > p_from + 5 or p_shots > 20 or p_dist is null or not (p_dist >= 0 and p_dist < 2000)
     or octet_length(coalesce(p_state, '{}'::jsonb)::text) > 600 then raise exception 'That shot doesn''t look right.'; end if;
  other := case when uid = m.challenger then m.opponent else m.challenger end;
  if (select count(*) from public.match_scores where match_id = m.id and user_id = uid and done and hole < p_hole) < p_hole - 1 then
    raise exception 'Finish the hole before first.'; end if;
  -- in step: a new hole opens once the other player has finished the one before. A hole you've already started can always be finished
  if r.shots is null and (select count(*) from public.match_scores where match_id = m.id and user_id = other and done and hole < p_hole) < p_hole - 1 then
    raise exception 'That hole opens when you''ve both finished the last one.'; end if;
  if m.holes = 1 and public.match_turn(m) is distinct from uid then raise exception 'It''s not your shot yet.'; end if;

  insert into public.match_scores (match_id, user_id, hole, shots, done, dist, state)
    values (m.id, uid, p_hole, p_shots, p_done, case when p_done then 0 else p_dist end, p_state)
    on conflict (match_id, user_id, hole) do update set shots = excluded.shots, done = excluded.done, dist = excluded.dist, state = excluded.state, updated_at = now();
  update public.matches set updated_at = now() where id = m.id returning * into m;
  select name into me from public.profiles where id = uid;
  select name into them from public.profiles where id = other;

  if p_done and (select count(*) from public.match_scores where match_id = m.id and done) = 2 * m.holes then
    select sum(shots) filter (where user_id = uid), sum(shots) filter (where user_id = other) into mine, theirs from public.match_scores where match_id = m.id;
    update public.matches set status = 'done', winner = case when mine < theirs then uid when theirs < mine then other end where id = m.id returning * into m;
    perform public.match_push(other, m.id, case when mine = theirs then 'You drew with ' || me when theirs < mine then 'You beat ' || me || '!' else me || ' won' end,
      theirs || ' to ' || mine || ' over ' || m.holes || case when m.holes = 1 then ' hole.' else ' holes.' end);
  elsif m.holes = 1 then
    if public.match_turn(m) = other then
      perform public.match_push(other, m.id, 'Your shot against ' || me, case when p_done then me || ' holed out in ' || p_shots || '.' else me || ' has played.' end); end if;
  elsif p_done then
    if exists (select 1 from public.match_scores where match_id = m.id and user_id = other and done and hole = p_hole) then
      perform public.match_push(other, m.id, 'Hole ' || p_hole + 1 || ' is open', me || ' has finished hole ' || p_hole || ' too.');
    else
      perform public.match_push(other, m.id, me || ' is waiting for you', me || ' has finished hole ' || p_hole || '. Your turn.');
    end if;
  end if;
  return public.match_json(m);
end $$;

/* ---------- watching a friend's shots ---------- */
create table if not exists public.match_shots (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  hole smallint not null check (hole between 1 and 18),
  n smallint not null check (n between 0 and 19),   -- shots already on the hole when it was hit
  shot jsonb not null,
  primary key (match_id, user_id, hole, n)
);
create index if not exists match_shots_user_idx on public.match_shots (user_id);
alter table public.match_shots enable row level security;
revoke all on public.match_shots from public, anon, authenticated;

-- keep one of your own shots, once the shot itself has been saved. The first copy stays
create or replace function public.match_replay_save(p_match uuid, p_hole int, p_n int, p_shot jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if p_n is null or p_n < 0 or p_shot is null or jsonb_typeof(p_shot) <> 'object' or octet_length(p_shot::text) > 6000 then raise exception 'That replay doesn''t look right.'; end if;
  if not exists (select 1 from public.matches m join public.match_scores s on s.match_id = m.id and s.user_id = uid and s.hole = p_hole and s.shots > p_n
                 where m.id = p_match and uid in (m.challenger, m.opponent)) then raise exception 'There''s no such shot.'; end if;
  insert into public.match_shots (match_id, user_id, hole, n, shot) values (p_match, uid, p_hole, p_n, p_shot) on conflict do nothing;
end $$;

-- the holes of your friend's you can watch: ones you've finished yourself, so it never gives you a look at a hole you have still to play.
-- In a play-off you can watch as you go, and once a match is over you can watch everything
create or replace function public.match_replays(p_match uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(h.hole order by h.hole), '[]'::jsonb) from (
    select distinct x.hole from public.matches m join public.match_shots x on x.match_id = m.id and x.user_id <> auth.uid()
     where m.id = p_match and auth.uid() in (m.challenger, m.opponent)
       and (m.holes = 1 or m.status = 'done'
            or exists (select 1 from public.match_scores s where s.match_id = m.id and s.user_id = auth.uid() and s.hole = x.hole and s.done))) h;
$$;

create or replace function public.match_replay(p_match uuid, p_hole int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.shot order by x.n), '[]'::jsonb) from public.match_shots x
   where x.match_id = p_match and x.hole = p_hole and x.user_id <> auth.uid() and public.match_replays(p_match) @> to_jsonb(p_hole);
$$;

revoke execute on function public.match_replay_save(uuid, int, int, jsonb), public.match_replays(uuid), public.match_replay(uuid, int) from public, anon;
grant execute on function public.match_replay_save(uuid, int, int, jsonb), public.match_replays(uuid), public.match_replay(uuid, int) to authenticated;

notify pgrst, 'reload schema';
