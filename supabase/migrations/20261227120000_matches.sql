-- 1v1 matches: challenge a friend to 1, 3, 9 or 18 holes.
-- Run once in Supabase > SQL Editor (or with the Supabase CLI). It only adds things: nothing the game already uses changes.
-- For notifications, also deploy the Edge Function supabase/functions/match-push (it uses the same Vault keys as
-- daily-reminder). Matches work without it; players just aren't told when it's their turn.
--
-- Testers only to start with: only players marked as testers see 1v1, and they can only challenge other testers.
--   Make someone a tester:  update public.profiles set tester = true where name = 'craig';
--   Open it to everyone:    update public.app_config set matches_open = true;
--
-- How it works:
--   * A player challenges another by username. The other accepts or declines. Unanswered challenges lapse after 7 days.
--   * 3, 9 and 18 holes: each plays at their own pace, but holes open three at a time. Both must finish 1-3 before 4-6 open.
--   * 1 hole: a play-off, shot for shot. The challenger tees off first, then whoever is further from the hole plays.
--   * Fewest shots over the match wins. The game builds the holes from the match's seed, so both get the same ones.
--   * Every shot is saved as it's hit. The server keeps the order of play; the game works out where the ball went.
--   * Nobody can read or write the tables directly. Everything goes through the functions below.
--   * To limit pestering: one open match per pair, 10 unanswered challenges at once, and after a decline that player
--     can't challenge you again for a day.

alter table public.app_config add column if not exists matches_open boolean not null default false;

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  seed text not null default replace(gen_random_uuid()::text, '-', ''),
  holes smallint not null check (holes in (1, 3, 9, 18)),
  challenger uuid not null references public.profiles(id) on delete cascade,
  opponent uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'declined', 'cancelled', 'done')),
  winner uuid references public.profiles(id) on delete set null,   -- null when done = a draw
  resigned uuid references public.profiles(id) on delete set null,
  challenger_seen timestamptz,   -- last had the match open, so nobody is notified about what's on their screen
  opponent_seen timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (challenger <> opponent)
);
create index if not exists matches_challenger_idx on public.matches (challenger, status);
create index if not exists matches_opponent_idx on public.matches (opponent, status);
create unique index if not exists matches_one_open_per_pair on public.matches (least(challenger, opponent), greatest(challenger, opponent))
  where status in ('pending', 'active');

create table if not exists public.match_scores (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  hole smallint not null check (hole between 1 and 18),
  shots smallint not null check (shots between 1 and 20),
  done boolean not null default false,
  dist numeric(6,2) not null default 0,   -- metres left to the hole
  state jsonb,                            -- where the ball lies, so the hole can be carried on
  updated_at timestamptz not null default now(),
  primary key (match_id, user_id, hole)
);
create index if not exists match_scores_user_idx on public.match_scores (user_id);
alter table public.matches enable row level security;
alter table public.match_scores enable row level security;
revoke all on public.matches, public.match_scores from public, anon, authenticated;

/* ---------- helpers, not callable from the game ---------- */
create or replace function public.can_match(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select matches_open from public.app_config where id = 1), false)
      or coalesce((select tester from public.profiles where id = p_user), false);
$$;

-- whose shot it is in a 1-hole play-off (null once both have holed out)
create or replace function public.match_turn(m public.matches)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare a public.match_scores; b public.match_scores;
begin
  if m.status <> 'active' or m.holes <> 1 then return null; end if;
  select * into a from public.match_scores where match_id = m.id and user_id = m.challenger and hole = 1;
  select * into b from public.match_scores where match_id = m.id and user_id = m.opponent and hole = 1;
  if a.shots is null then return m.challenger; end if;
  if b.shots is null then return m.opponent; end if;
  if a.done and b.done then return null; end if;
  if a.done then return m.opponent; end if;
  if b.done then return m.challenger; end if;
  return case when b.dist > a.dist then m.opponent else m.challenger end;
end $$;

create or replace function public.match_json(m public.matches)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'seed', m.seed, 'holes', m.holes, 'status', m.status, 'challenger', m.challenger, 'opponent', m.opponent,
    'cname', (select name from public.profiles where id = m.challenger), 'oname', (select name from public.profiles where id = m.opponent),
    'winner', m.winner, 'resigned', m.resigned, 'turn', public.match_turn(m), 'updated_at', m.updated_at,
    'scores', coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'hole', s.hole, 'shots', s.shots, 'done', s.done, 'dist', s.dist, 'state', s.state) order by s.hole)
                          from public.match_scores s where s.match_id = m.id), '[]'::jsonb));
$$;

-- a phone notification through the match-push Edge Function. Never stops the game: any problem is swallowed
create or replace function public.match_push(p_to uuid, p_match uuid, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if not exists (select 1 from public.push_subs where user_id = p_to) then return; end if;
  if exists (select 1 from public.matches where id = p_match
              and case when challenger = p_to then challenger_seen else opponent_seen end > now() - interval '12 seconds') then return; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'reminder_cron_secret';
  if k is null then return; end if;
  perform net.http_post(
    url := 'https://idmenfeehvygqzdbmwxc.supabase.co/functions/v1/match-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', k),
    body := jsonb_build_object('user_id', p_to, 'match_id', p_match, 'title', p_title, 'body', p_body),
    timeout_milliseconds := 10000);
exception when others then null;
end $$;

/* ---------- what the game calls ---------- */
create or replace function public.match_list()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not public.can_match(uid) then return null; end if;   -- the game hides 1v1
  update public.matches set status = 'cancelled', updated_at = now()
   where status = 'pending' and created_at < now() - interval '7 days' and uid in (challenger, opponent);
  return coalesce((select jsonb_agg(public.match_json(x) order by x.updated_at desc) from (
    select * from public.matches where uid in (challenger, opponent)
       and (status in ('pending', 'active') or status = 'done' and updated_at > now() - interval '30 days')
     order by (status in ('pending', 'active')) desc, updated_at desc limit 40) x), '[]'::jsonb);
end $$;

create or replace function public.match_get(p_match uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.matches;
begin
  update public.matches set challenger_seen = case when challenger = uid then now() else challenger_seen end,
                            opponent_seen = case when opponent = uid then now() else opponent_seen end
   where id = p_match and uid in (challenger, opponent) returning * into m;
  if m.id is null then raise exception 'That match isn''t there any more.'; end if;
  return public.match_json(m);
end $$;

create or replace function public.match_challenge(p_name text, p_holes int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; other public.profiles; m public.matches;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not public.can_match(uid) then raise exception '1v1 is only open to testers for now.'; end if;
  if p_holes is null or p_holes not in (1, 3, 9, 18) then raise exception 'Pick 1, 3, 9 or 18 holes.'; end if;
  select name into me from public.profiles where id = uid;
  if me is null then raise exception 'Pick a username first.'; end if;
  select * into other from public.profiles where lower(name) = lower(btrim(p_name)) limit 1;
  if other.id is null then raise exception 'There''s no player with that username.'; end if;
  if other.id = uid then raise exception 'You can''t challenge yourself.'; end if;
  if not public.can_match(other.id) then raise exception '% isn''t a tester yet, and 1v1 is only open to testers for now.', other.name; end if;
  update public.matches set status = 'cancelled', updated_at = now()
   where status = 'pending' and created_at < now() - interval '7 days' and uid in (challenger, opponent);
  if (select count(*) from public.matches where challenger = uid and status = 'pending') >= 10 then
    raise exception 'You have 10 challenges waiting for an answer. Wait for some replies first.'; end if;
  if exists (select 1 from public.matches where challenger = uid and opponent = other.id and status = 'declined' and updated_at > now() - interval '1 day') then
    raise exception '% said no to your last challenge. Try again tomorrow.', other.name; end if;
  begin
    insert into public.matches (holes, challenger, opponent, challenger_seen) values (p_holes, uid, other.id, now()) returning * into m;
  exception when unique_violation then raise exception 'You already have a match with %. Finish that one first.', other.name;
  end;
  perform public.match_push(other.id, m.id, me || ' challenged you', case when p_holes = 1 then 'A 1-hole play-off, shot for shot. Are you in?' else p_holes || ' holes, 1v1. Are you in?' end);
  return public.match_json(m);
end $$;

-- the opponent accepts or declines; the challenger can take the challenge back (p_yes false)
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
    perform public.match_push(m.challenger, m.id, me || ' accepted', case when m.holes = 1 then 'You tee off first.' else 'Holes 1 to 3 are open.' end);
  elsif m.status = 'declined' then
    perform public.match_push(m.challenger, m.id, me || ' said no this time', 'Challenge someone else?');
  end if;
  return public.match_json(m);
end $$;

-- save a shot. p_from = shots already on this hole, p_shots = the count after it (penalties and tap-ins included).
-- Sending the same shot twice is harmless, so the game can retry on a bad signal
create or replace function public.match_shot(p_match uuid, p_hole int, p_from int, p_shots int, p_dist numeric, p_done boolean, p_state jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.matches; r public.match_scores; other uuid; me text; them text; block int; mine int; theirs int;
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
  block := ((p_hole - 1) / 3) * 3;
  if (select count(*) from public.match_scores where match_id = m.id and user_id = other and done and hole <= block) < block then
    raise exception 'Those holes open when you''ve both finished the last three.'; end if;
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
  elsif p_done and p_hole % 3 = 0 then
    if (select count(*) from public.match_scores where match_id = m.id and user_id = other and done and hole <= p_hole) = p_hole then
      perform public.match_push(other, m.id, 'Next holes are open', me || ' has finished too. Holes ' || p_hole + 1 || ' to ' || p_hole + 3 || ' are ready.');
    else
      perform public.match_push(other, m.id, me || ' is waiting for you', me || ' has finished holes ' || p_hole - 2 || ' to ' || p_hole || '. Your turn.');
    end if;
  end if;
  return public.match_json(m);
end $$;

create or replace function public.match_resign(p_match uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.matches; other uuid; me text;
begin
  select * into m from public.matches where id = p_match and uid in (challenger, opponent) for update;
  if m.id is null then raise exception 'That match isn''t there any more.'; end if;
  if m.status <> 'active' then return public.match_json(m); end if;
  other := case when uid = m.challenger then m.opponent else m.challenger end;
  update public.matches set status = 'done', resigned = uid, winner = other, updated_at = now() where id = m.id returning * into m;
  select name into me from public.profiles where id = uid;
  perform public.match_push(other, m.id, 'You beat ' || me || '!', me || ' gave up the match.');
  return public.match_json(m);
end $$;

revoke execute on function public.can_match(uuid), public.match_turn(public.matches), public.match_json(public.matches), public.match_push(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.match_list(), public.match_get(uuid), public.match_challenge(text, int), public.match_respond(uuid, boolean),
  public.match_shot(uuid, int, int, int, numeric, boolean, jsonb), public.match_resign(uuid) from public, anon;
grant execute on function public.match_list(), public.match_get(uuid), public.match_challenge(text, int), public.match_respond(uuid, boolean),
  public.match_shot(uuid, int, int, int, numeric, boolean, jsonb), public.match_resign(uuid) to authenticated;

notify pgrst, 'reload schema';
