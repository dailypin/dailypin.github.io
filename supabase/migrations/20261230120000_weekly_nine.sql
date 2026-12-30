-- The weekly nine: nine holes, the same for everyone, new every Sunday at 00:00 UTC, with a leaderboard.
-- Run once in Supabase > SQL Editor, after 20261229180000_gimmes.sql. Before or after the game update: until it's run, the game doesn't show the weekly nine.
-- It only adds to rounds. Rounds and matches being played carry on. Safe to run more than once. No functions need redeploying.
--
-- How it works: a player's go is a round with only them in it and a week set, so shots are saved, carried on and replayed the way they are in any round.
--   * One go a week each. There's no way to start again.
--   * Everyone gets the same seed, so the game builds the same nine holes.
--   * You can start until the week ends. If you're on the course at that moment you have three more hours to get round.
--   * Open to the same people as rounds (can_match).
begin;
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'rounds' and column_name = 'gimme') then
    raise exception 'Run 20261229180000_gimmes.sql first.'; end if;
end $$;
alter table public.rounds add column if not exists week date;   -- the Sunday it started on. Null for an ordinary round
create unique index if not exists rounds_week_host_idx on public.rounds (week, host) where week is not null;

create or replace function public.weekly_sunday(p_back int default 0)
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'utc')::date - extract(dow from now() at time zone 'utc')::int - 7 * p_back;
$$;

-- the same as before, with the week
create or replace function public.round_json(r public.rounds)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'seed', r.seed, 'holes', r.holes, 'kind', r.kind, 'gimme', r.gimme, 'week', r.week, 'host', r.host, 'status', r.status, 'updated_at', r.updated_at, 'created_at', r.created_at,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', f.name, 'avatar_v', f.avatar_v, 'team', p.team, 'status', p.status, 'idle', p.acted < now() - interval '1 day') order by p.pos)
                           from public.round_players p join public.profiles f on f.id = p.user_id where p.round_id = r.id), '[]'::jsonb),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('side', s.side, 'hole', s.hole, 'shots', s.shots, 'turn', s.turn, 'done', s.done, 'dist', s.dist, 'state', s.state) order by s.hole)
                          from public.round_scores s where s.round_id = r.id), '[]'::jsonb),
    -- balls hit for a team shot that isn't settled yet
    'balls', case when r.kind = 'stroke' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('u', h.user_id, 'side', h.side, 'hole', h.hole, 'dist', h.dist, 'holed', h.holed, 'l', h.state->>'l') order by h.created_at)
                          from public.round_hits h join public.round_scores s on s.round_id = h.round_id and s.side = h.side and s.hole = h.hole and s.turn = h.turn and not s.done
                          where h.round_id = r.id), '[]'::jsonb) end);
$$;

-- the same as before, with the weekly nine
create or replace function public.round_check(p_round uuid)
returns public.rounds language plpgsql security definer set search_path = '' as $$
declare r public.rounds; waiting int; playing int; p record; t text; left_ int;
begin
  select * into r from public.rounds where id = p_round for update;
  if r.id is null or r.status in ('done', 'cancelled') then return r; end if;
  -- the weekly nine is one player on their own: it's done when they've finished, and never called off for want of players
  if r.week is not null then
    if (select count(*) from public.round_scores s where s.round_id = r.id and s.done) >= r.holes then
      update public.rounds set status = 'done', updated_at = now() where id = r.id returning * into r; end if;
    return r;
  end if;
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

-- the same as before, without the weekly nine, which has its own page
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
     where r.week is null and (r.status in ('open', 'active') or r.status = 'done' and r.updated_at > now() - interval '30 days')
     order by (r.status in ('open', 'active')) desc, r.updated_at desc limit 40) y), '[]'::jsonb);
end $$;

-- no more shots once the week is over
create or replace function public.weekly_hit_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare w date;
begin
  select week into w from public.rounds where id = new.round_id;
  if w is not null and (now() at time zone 'utc') >= w + interval '7 days 3 hours' then raise exception 'This week''s nine has finished.'; end if;
  return new;
end $$;
drop trigger if exists weekly_hit_check on public.round_hits;
create trigger weekly_hit_check before insert on public.round_hits for each row execute function public.weekly_hit_check();

/* ---------- what the game calls ---------- */
-- the week, your go if you've had one, and the leaderboard. p_back: 0 = this week, 1 = last week
create or replace function public.weekly_get(p_back int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); w date; mine public.rounds; b int := coalesce(p_back, 0);
begin
  if uid is null or not public.can_match(uid) then return null; end if;   -- the game hides it
  if b not in (0, 1) then raise exception 'There''s no such week.'; end if;
  w := public.weekly_sunday(b);
  select * into mine from public.rounds where week = w and host = uid;
  return jsonb_build_object('week', w, 'seed', 'week-' || w, 'holes', 9, 'ends', ((w + 7)::timestamp at time zone 'utc'),
    'me', case when mine.id is null then null else public.round_json(mine) end,
    -- s: [hole, shots] for each hole they've finished. Finished cards first, then the fewest shots
    'board', coalesce((select jsonb_agg(jsonb_build_object('id', x.host, 'round', x.id, 'name', x.name, 'avatar_v', x.avatar_v, 's', x.s) order by x.thru desc, x.tot)
       from (select r.id, r.host, f.name, f.avatar_v, count(*) thru, sum(s.shots) tot, jsonb_agg(jsonb_build_array(s.hole, s.shots) order by s.hole) s
               from public.rounds r join public.profiles f on f.id = r.host join public.round_scores s on s.round_id = r.id and s.done
              where r.week = w group by r.id, r.host, f.name, f.avatar_v order by (r.host = uid) desc, count(*) desc, sum(s.shots) limit 500) x), '[]'::jsonb));
end $$;

-- tee off, or carry on if you already have
create or replace function public.weekly_start()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); w date := public.weekly_sunday(); r public.rounds;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not public.can_match(uid) then raise exception 'The weekly nine is only open to testers for now.'; end if;
  if not exists (select 1 from public.profiles where id = uid) then raise exception 'Pick a username first.'; end if;
  insert into public.rounds (seed, holes, kind, host, status, gimme, week) values ('week-' || w, 9, 'stroke', uid, 'active', 2, w)
    on conflict (week, host) where week is not null do nothing;
  select * into r from public.rounds where week = w and host = uid;
  insert into public.round_players (round_id, user_id, status, seen) values (r.id, uid, 'in', now()) on conflict do nothing;
  return public.round_json(r);
end $$;

-- someone's shots on a hole. Only once you've finished it yourself, or the week is over
create or replace function public.weekly_replay(p_round uuid, p_hole int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.rounds;
begin
  select * into r from public.rounds where id = p_round and week is not null;
  if r.id is null or uid is null or not public.can_match(uid) then return '[]'::jsonb; end if;
  if r.week >= public.weekly_sunday() and not exists (select 1 from public.rounds m join public.round_scores s on s.round_id = m.id
      where m.week = r.week and m.host = uid and s.hole = p_hole and s.done) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(h.shot order by h.turn) from public.round_hits h where h.round_id = r.id and h.hole = p_hole and h.shot is not null), '[]'::jsonb);
end $$;

revoke execute on function public.round_json(public.rounds), public.round_check(uuid), public.weekly_sunday(int), public.weekly_hit_check() from public, anon, authenticated;
revoke execute on function public.weekly_get(int), public.weekly_start(), public.weekly_replay(uuid, int) from public, anon;
grant execute on function public.weekly_get(int), public.weekly_start(), public.weekly_replay(uuid, int) to authenticated;
commit;

notify pgrst, 'reload schema';
