-- Rounds: 2 to 4 players, 1, 3, 9 or 18 holes. This takes over from 1v1 matches: a 1v1 is now a two-player round.
-- Run once in Supabase > SQL Editor BEFORE the game update goes live (until it's run, the game keeps offering 1v1 matches).
-- It only adds things. Matches already being played carry on and finish as they are. Safe to run more than once. No functions need redeploying.
--
-- Who can play is the same switch as 1v1 (can_match): testers, or everyone once app_config.matches_open is true.
--
-- How it works:
--   * stroke:   everyone plays their own ball at their own pace. Fewest shots wins. Invited players can join late; the host can start straight away.
--   * scramble: one team. Everyone hits each shot, and the team plays on from the best ball. It starts once everyone has answered.
--   * teams:    a 2 v 2 scramble. If someone says no, it becomes a scramble for whoever is left.
--   * The best ball: one that's holed, then one without a penalty, then the closest. The next shot opens once everyone in the team has hit,
--     or straight away when a ball goes in.
--   * The server keeps the order of play and the shots. The game builds the holes from the round's seed and works out where each ball went.
--   * Nobody can read or write the tables directly. Everything goes through the functions below.
--   * Invites lapse after 3 days, and a round nobody has touched for 14 days is closed. The host can drop someone who hasn't answered,
--     or who hasn't played for a day, so one missing player can't stop a round.

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  seed text not null default replace(gen_random_uuid()::text, '-', ''),
  holes smallint not null check (holes in (1, 3, 9, 18)),
  kind text not null check (kind in ('stroke', 'scramble', 'teams')),
  host uuid references public.profiles(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'active', 'done', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.round_players (
  round_id uuid not null references public.rounds(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  team smallint not null default 1 check (team in (1, 2)),
  pos smallint not null default 0,
  status text not null default 'invited' check (status in ('invited', 'in', 'out', 'left')),   -- out = said no, left = stopped playing
  seen timestamptz,                                  -- last had the round open, so nobody is notified about what's on their screen
  acted timestamptz not null default now(),          -- last answered or played
  primary key (round_id, user_id)
);
create index if not exists round_players_user_idx on public.round_players (user_id, status);
-- side: the player's id in stroke play, '1' or '2' for a team. turn: how many shots the side has finished on the hole
create table if not exists public.round_scores (
  round_id uuid not null references public.rounds(id) on delete cascade,
  side text not null,
  hole smallint not null check (hole between 1 and 18),
  shots smallint not null default 0 check (shots between 0 and 20),
  turn smallint not null default 0,
  done boolean not null default false,
  dist numeric(6,2) not null default 0,
  state jsonb,                                       -- where the ball lies. u = whose ball it is
  primary key (round_id, side, hole)
);
-- every ball hit: the choices in a scramble, and what replays are made from
create table if not exists public.round_hits (
  round_id uuid not null references public.rounds(id) on delete cascade,
  side text not null,
  hole smallint not null check (hole between 1 and 18),
  turn smallint not null check (turn between 0 and 19),
  user_id uuid not null references public.profiles(id) on delete cascade,
  shots smallint not null, done boolean not null, holed boolean not null, dist numeric(6,2) not null, state jsonb, shot jsonb,
  created_at timestamptz not null default now(),
  primary key (round_id, side, hole, turn, user_id)
);
create index if not exists round_hits_user_idx on public.round_hits (user_id);
alter table public.rounds enable row level security;
alter table public.round_players enable row level security;
alter table public.round_scores enable row level security;
alter table public.round_hits enable row level security;
revoke all on public.rounds, public.round_players, public.round_scores, public.round_hits from public, anon, authenticated;

/* ---------- helpers, not callable from the game ---------- */
create or replace function public.round_json(r public.rounds)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'seed', r.seed, 'holes', r.holes, 'kind', r.kind, 'host', r.host, 'status', r.status, 'updated_at', r.updated_at, 'created_at', r.created_at,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', f.name, 'avatar_v', f.avatar_v, 'team', p.team, 'status', p.status, 'idle', p.acted < now() - interval '1 day') order by p.pos)
                           from public.round_players p join public.profiles f on f.id = p.user_id where p.round_id = r.id), '[]'::jsonb),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('side', s.side, 'hole', s.hole, 'shots', s.shots, 'turn', s.turn, 'done', s.done, 'dist', s.dist, 'state', s.state) order by s.hole)
                          from public.round_scores s where s.round_id = r.id), '[]'::jsonb),
    -- balls hit for a team shot that isn't settled yet
    'balls', case when r.kind = 'stroke' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('u', h.user_id, 'side', h.side, 'hole', h.hole, 'dist', h.dist, 'holed', h.holed, 'l', h.state->>'l') order by h.created_at)
                          from public.round_hits h join public.round_scores s on s.round_id = h.round_id and s.side = h.side and s.hole = h.hole and s.turn = h.turn and not s.done
                          where h.round_id = r.id), '[]'::jsonb) end);
$$;

create or replace function public.round_push(p_to uuid, p_round uuid, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.round_players where round_id = p_round and user_id = p_to and seen > now() - interval '12 seconds') then return; end if;
  perform public.match_push(p_to, p_round, p_title, p_body);   -- the same sender as 1v1: it opens the game at ?match=<id>
exception when others then null;
end $$;

-- settle a team's shot if everyone still in has hit it. Returns true if it moved on
create or replace function public.round_settle_shot(r public.rounds, p_side text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare s public.round_scores; b public.round_hits; missing int; fin int; who text; p record;
begin
  if r.kind = 'stroke' or r.status <> 'active' then return false; end if;
  select * into s from public.round_scores where round_id = r.id and side = p_side and not done order by hole limit 1;
  if s.hole is null then return false; end if;
  select count(*) into missing from public.round_players q where q.round_id = r.id and q.status = 'in' and q.team::text = p_side
     and not exists (select 1 from public.round_hits h where h.round_id = r.id and h.side = p_side and h.hole = s.hole and h.turn = s.turn and h.user_id = q.user_id);
  -- a ball holed in one more shot can't be beaten, so nobody has to wait for the rest
  if missing > 0 and not exists (select 1 from public.round_hits h where h.round_id = r.id and h.side = p_side and h.hole = s.hole and h.turn = s.turn and h.holed and h.shots = s.shots + 1) then return false; end if;
  select * into b from public.round_hits h where h.round_id = r.id and h.side = p_side and h.hole = s.hole and h.turn = s.turn
   order by h.holed desc, h.shots, h.dist, h.created_at limit 1;
  if b.user_id is null then return false; end if;
  update public.round_scores set shots = b.shots, turn = s.turn + 1, done = b.done, dist = case when b.done then 0 else b.dist end,
         state = coalesce(b.state, '{}'::jsonb) || jsonb_build_object('u', b.user_id)
   where round_id = r.id and side = p_side and hole = s.hole;
  select count(*) into fin from public.round_scores where round_id = r.id and side = p_side and done;
  if fin < r.holes then
    select name into who from public.profiles where id = b.user_id;
    for p in select user_id from public.round_players where round_id = r.id and status = 'in' and team::text = p_side and user_id is distinct from auth.uid() loop
      perform public.round_push(p.user_id, r.id, 'Your shot in the scramble', case when b.done then 'Hole ' || s.hole + 1 || ' is open.' else 'You''re playing from ' || case when b.user_id = p.user_id then 'your' else who || '''s' end || ' ball.' end);
    end loop;
  end if;
  return true;
end $$;

-- start it, or finish it, if it's time
create or replace function public.round_check(p_round uuid)
returns public.rounds language plpgsql security definer set search_path = '' as $$
declare r public.rounds; waiting int; playing int; p record; t text; left_ int;
begin
  select * into r from public.rounds where id = p_round for update;
  if r.id is null or r.status in ('done', 'cancelled') then return r; end if;
  select count(*) filter (where status = 'invited'), count(*) filter (where status = 'in') into waiting, playing from public.round_players where round_id = r.id;

  if r.status = 'open' then
    if waiting > 0 then return r; end if;
    if playing < 2 then update public.rounds set status = 'cancelled', updated_at = now() where id = r.id returning * into r; return r; end if;
    if r.kind = 'teams' and playing < 4 then
      update public.round_players set team = 1 where round_id = r.id;
      update public.rounds set kind = 'scramble' where id = r.id returning * into r;
    end if;
    update public.rounds set status = 'active', updated_at = now() where id = r.id returning * into r;
    for p in select user_id from public.round_players where round_id = r.id and status = 'in' and user_id is distinct from auth.uid() loop
      perform public.round_push(p.user_id, r.id, 'Everyone''s in', 'Hole 1 is open. Tee off when you''re ready.'); end loop;
    return r;
  end if;

  if r.kind = 'stroke' then
    if waiting = 0 and playing < 2 then
      -- nobody left to play against: it only counts if someone else finished
      if (select count(*) from public.round_players q where q.round_id = r.id and (select count(*) from public.round_scores s where s.round_id = r.id and s.side = q.user_id::text and s.done) = r.holes) >= 2 then
        update public.rounds set status = 'done', updated_at = now() where id = r.id returning * into r;
      else update public.rounds set status = 'cancelled', updated_at = now() where id = r.id returning * into r; end if;
      return r;
    end if;
    select count(*) into left_ from public.round_players q where q.round_id = r.id and q.status = 'in'
       and (select count(*) from public.round_scores s where s.round_id = r.id and s.side = q.user_id::text and s.done) < r.holes;
    if waiting > 0 or left_ > 0 then return r; end if;
    update public.rounds set status = 'done', updated_at = now() where id = r.id returning * into r;
  else
    foreach t in array case when r.kind = 'teams' then array['1', '2'] else array['1'] end loop perform public.round_settle_shot(r, t); end loop;
    if playing = 0 then update public.rounds set status = 'cancelled', updated_at = now() where id = r.id returning * into r; return r; end if;
    if r.kind = 'teams' and (select count(distinct team) from public.round_players where round_id = r.id and status = 'in') < 2 then
      update public.rounds set status = 'done', updated_at = now() where id = r.id returning * into r;   -- a whole team has gone: the other wins
    else
      select count(*) into left_ from (select distinct q.team::text side from public.round_players q where q.round_id = r.id and q.status = 'in') x
       where (select count(*) from public.round_scores s where s.round_id = r.id and s.side = x.side and s.done) < r.holes;
      if left_ > 0 then return r; end if;
      update public.rounds set status = 'done', updated_at = now() where id = r.id returning * into r;
    end if;
  end if;
  for p in select user_id from public.round_players where round_id = r.id and status = 'in' and user_id is distinct from auth.uid() loop
    perform public.round_push(p.user_id, r.id, 'Your round is finished', 'See how everyone did.'); end loop;
  return r;
end $$;

/* ---------- what the game calls ---------- */
create or replace function public.round_list()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); x uuid;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not public.can_match(uid) then return null; end if;   -- the game hides rounds
  for x in select r.id from public.rounds r join public.round_players me on me.round_id = r.id and me.user_id = uid
            where r.status in ('open', 'active') and exists (select 1 from public.round_players q where q.round_id = r.id and q.status = 'invited' and q.acted < now() - interval '3 days') loop
    update public.round_players set status = 'out' where round_id = x and status = 'invited' and acted < now() - interval '3 days';
    perform public.round_check(x);
  end loop;
  update public.rounds r set status = 'done' where r.status = 'active' and r.updated_at < now() - interval '14 days'
     and exists (select 1 from public.round_players q where q.round_id = r.id and q.user_id = uid);
  return coalesce((select jsonb_agg(public.round_json(y) order by y.updated_at desc) from (
    select r.* from public.rounds r join public.round_players me on me.round_id = r.id and me.user_id = uid and me.status in ('invited', 'in')
     where r.status in ('open', 'active') or r.status = 'done' and r.updated_at > now() - interval '30 days'
     order by (r.status in ('open', 'active')) desc, r.updated_at desc limit 40) y), '[]'::jsonb);
end $$;

create or replace function public.round_get(p_round uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds;
begin
  update public.round_players set seen = now() where round_id = p_round and user_id = uid;
  if not found then raise exception 'That round isn''t there any more.'; end if;
  r := public.round_check(p_round);
  return public.round_json(r);
end $$;

-- p_names: one to three usernames. For 2 v 2 the first is your partner
create or replace function public.round_create(p_names text[], p_holes int, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r public.rounds; nm text; o public.profiles; ids uuid[] := '{}'; i int := 0; label text;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not public.can_match(uid) then raise exception 'Rounds are only open to testers for now.'; end if;
  if p_holes is null or p_holes not in (1, 3, 9, 18) then raise exception 'Pick 1, 3, 9 or 18 holes.'; end if;
  if p_kind is null or p_kind not in ('stroke', 'scramble', 'teams') then raise exception 'Pick a game.'; end if;
  select name into me from public.profiles where id = uid;
  if me is null then raise exception 'Pick a username first.'; end if;
  if coalesce(cardinality(p_names), 0) not between 1 and 3 then raise exception 'Pick one, two or three friends.'; end if;
  if p_kind = 'teams' and cardinality(p_names) <> 3 then raise exception '2 v 2 needs four players.'; end if;
  foreach nm in array p_names loop
    select * into o from public.profiles where lower(name) = lower(btrim(nm)) limit 1;
    if o.id is null then raise exception 'There''s no player called %.', left(btrim(nm), 30); end if;
    if o.id = uid then raise exception 'You''re already in it.'; end if;
    if o.id = any (ids) then raise exception '% is in twice.', o.name; end if;
    if not public.can_match(o.id) then raise exception '% isn''t a tester yet, and rounds are only open to testers for now.', o.name; end if;
    if exists (select 1 from public.rounds x join public.round_players q on q.round_id = x.id where x.host = uid and q.user_id = o.id and q.status = 'out' and q.acted > now() - interval '1 day') then
      raise exception '% said no to your last round. Try again tomorrow.', o.name; end if;
    ids := ids || o.id;
  end loop;
  if (select count(*) from public.rounds x join public.round_players q on q.round_id = x.id where x.host = uid and x.status in ('open', 'active') and q.status = 'invited' and q.acted > now() - interval '3 days') + cardinality(ids) > 12 then
    raise exception 'You have a lot of invites waiting for an answer. Wait for some replies first.'; end if;
  insert into public.rounds (holes, kind, host, status) values (p_holes, p_kind, uid, case when p_kind = 'stroke' then 'active' else 'open' end) returning * into r;
  insert into public.round_players (round_id, user_id, team, pos, status, seen) values (r.id, uid, 1, 0, 'in', now());
  label := case when p_holes = 1 then '1 hole' else p_holes || ' holes' end || case p_kind when 'stroke' then '' when 'scramble' then ', scramble' else ', 2 v 2 scramble' end;
  foreach o.id in array ids loop
    i := i + 1;
    insert into public.round_players (round_id, user_id, team, pos) values (r.id, o.id, case when p_kind = 'teams' and i > 1 then 2 else 1 end, i);
    perform public.round_push(o.id, r.id, me || ' wants to play', label || '. Are you in?');
  end loop;
  return public.round_json(r);
end $$;

-- answer an invite. The host saying no before it starts calls the round off
create or replace function public.round_respond(p_round uuid, p_yes boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds; me public.round_players; who text;
begin
  select * into r from public.rounds where id = p_round for update;
  select * into me from public.round_players where round_id = p_round and user_id = uid;
  if me.user_id is null then raise exception 'That round isn''t there any more.'; end if;
  if r.status in ('done', 'cancelled') then return public.round_json(r); end if;
  if uid = r.host and p_yes is false and r.status = 'open' then
    update public.rounds set status = 'cancelled', updated_at = now() where id = r.id returning * into r;
    return public.round_json(r);
  end if;
  if me.status <> 'invited' then return public.round_json(r); end if;
  update public.round_players set status = case when p_yes then 'in' else 'out' end, acted = now(), seen = now() where round_id = r.id and user_id = uid;
  update public.rounds set updated_at = now() where id = r.id;
  if r.host is not null then
    select name into who from public.profiles where id = uid;
    perform public.round_push(r.host, r.id, who || case when p_yes then ' is in' else ' can''t make it' end, case when p_yes then 'Your round is filling up.' else 'The round carries on without them.' end);
  end if;
  r := public.round_check(p_round);
  return public.round_json(r);
end $$;

-- save one ball. p_turn: shots the side had finished on the hole before this one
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

-- stop playing
create or replace function public.round_leave(p_round uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds;
begin
  select * into r from public.rounds where id = p_round for update;
  update public.round_players set status = 'left', acted = now() where round_id = p_round and user_id = uid and status = 'in';
  if not found then raise exception 'You''re not in this round.'; end if;
  update public.rounds set updated_at = now() where id = p_round;
  r := public.round_check(p_round);
  return public.round_json(r);
end $$;

-- the host carries on without someone who hasn't answered, or hasn't played for a day
create or replace function public.round_drop(p_round uuid, p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds; q public.round_players;
begin
  select * into r from public.rounds where id = p_round for update;
  if r.id is null or r.host is distinct from uid then raise exception 'Only the player who started the round can do that.'; end if;
  select * into q from public.round_players where round_id = p_round and user_id = p_user;
  if q.user_id is null or p_user = uid or q.status not in ('invited', 'in') then return public.round_json(r); end if;
  if q.status = 'in' and q.acted > now() - interval '1 day' then raise exception 'They''ve played today. Give them a day first.'; end if;
  -- acted stays as it was: being dropped isn't the same as saying no
  update public.round_players set status = 'left' where round_id = p_round and user_id = p_user;
  update public.rounds set updated_at = now() where id = p_round;
  r := public.round_check(p_round);
  return public.round_json(r);
end $$;

-- one player's shots on a hole. Only once your side has finished it, so it never gives you a look at a hole you have still to play
create or replace function public.round_replay(p_round uuid, p_hole int, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds; me public.round_players;
begin
  select * into r from public.rounds where id = p_round;
  select * into me from public.round_players where round_id = p_round and user_id = uid;
  if me.user_id is null then return '[]'::jsonb; end if;
  if r.status <> 'done' and not exists (select 1 from public.round_scores where round_id = r.id and side = case when r.kind = 'stroke' then uid::text else me.team::text end and hole = p_hole and done) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(h.shot order by h.turn) from public.round_hits h where h.round_id = r.id and h.hole = p_hole and h.user_id = p_user and h.shot is not null), '[]'::jsonb);
end $$;

revoke execute on function public.round_json(public.rounds), public.round_push(uuid, uuid, text, text), public.round_settle_shot(public.rounds, text), public.round_check(uuid) from public, anon, authenticated;
revoke execute on function public.round_list(), public.round_get(uuid), public.round_create(text[], int, text), public.round_respond(uuid, boolean),
  public.round_hit(uuid, int, int, int, numeric, boolean, boolean, jsonb, jsonb), public.round_leave(uuid), public.round_drop(uuid, uuid), public.round_replay(uuid, int, uuid) from public, anon;
grant execute on function public.round_list(), public.round_get(uuid), public.round_create(text[], int, text), public.round_respond(uuid, boolean),
  public.round_hit(uuid, int, int, int, numeric, boolean, boolean, jsonb, jsonb), public.round_leave(uuid), public.round_drop(uuid, uuid), public.round_replay(uuid, int, uuid) to authenticated;

notify pgrst, 'reload schema';
