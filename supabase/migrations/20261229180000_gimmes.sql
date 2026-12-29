-- Gimmes: the host picks how close to the hole counts when starting a round (0 = none, or 2, 3, 4 or 6 feet).
-- Run once in Supabase > SQL Editor BEFORE the game update goes live. Until it's run, rounds can only be started with 2 ft gimmes.
-- Rounds already being played keep 2 ft, which is what they had. Older copies of the game still work and get 2 ft. Safe to run more than once.
begin;
alter table public.rounds add column if not exists gimme smallint not null default 2 check (gimme in (0, 2, 3, 4, 6));

create or replace function public.round_json(r public.rounds)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'seed', r.seed, 'holes', r.holes, 'kind', r.kind, 'gimme', r.gimme, 'host', r.host, 'status', r.status, 'updated_at', r.updated_at, 'created_at', r.created_at,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', f.name, 'avatar_v', f.avatar_v, 'team', p.team, 'status', p.status, 'idle', p.acted < now() - interval '1 day') order by p.pos)
                           from public.round_players p join public.profiles f on f.id = p.user_id where p.round_id = r.id), '[]'::jsonb),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('side', s.side, 'hole', s.hole, 'shots', s.shots, 'turn', s.turn, 'done', s.done, 'dist', s.dist, 'state', s.state) order by s.hole)
                          from public.round_scores s where s.round_id = r.id), '[]'::jsonb),
    -- balls hit for a team shot that isn't settled yet
    'balls', case when r.kind = 'stroke' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('u', h.user_id, 'side', h.side, 'hole', h.hole, 'dist', h.dist, 'holed', h.holed, 'l', h.state->>'l') order by h.created_at)
                          from public.round_hits h join public.round_scores s on s.round_id = h.round_id and s.side = h.side and s.hole = h.hole and s.turn = h.turn and not s.done
                          where h.round_id = r.id), '[]'::jsonb) end);
$$;

-- the old version has to go, or a call without p_gimme could mean either
drop function if exists public.round_create(text[], int, text);
create or replace function public.round_create(p_names text[], p_holes int, p_kind text, p_gimme int default 2)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r public.rounds; nm text; o public.profiles; ids uuid[] := '{}'; i int := 0; label text;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not public.can_match(uid) then raise exception 'Rounds are only open to testers for now.'; end if;
  if p_holes is null or p_holes not in (1, 3, 9, 18) then raise exception 'Pick 1, 3, 9 or 18 holes.'; end if;
  if p_kind is null or p_kind not in ('stroke', 'scramble', 'teams') then raise exception 'Pick a game.'; end if;
  if p_gimme is null or p_gimme not in (0, 2, 3, 4, 6) then raise exception 'Pick a gimme distance.'; end if;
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
  insert into public.rounds (holes, kind, gimme, host, status) values (p_holes, p_kind, p_gimme, uid, case when p_kind = 'stroke' then 'active' else 'open' end) returning * into r;
  insert into public.round_players (round_id, user_id, team, pos, status, seen) values (r.id, uid, 1, 0, 'in', now());
  label := case when p_holes = 1 then '1 hole' else p_holes || ' holes' end || case p_kind when 'stroke' then '' when 'scramble' then ', scramble' else ', 2 v 2 scramble' end;
  foreach o.id in array ids loop
    i := i + 1;
    insert into public.round_players (round_id, user_id, team, pos) values (r.id, o.id, case when p_kind = 'teams' and i > 1 then 2 else 1 end, i);
    perform public.round_push(o.id, r.id, me || ' wants to play', label || '. Are you in?');
  end loop;
  return public.round_json(r);
end $$;

revoke execute on function public.round_json(public.rounds) from public, anon, authenticated;
revoke execute on function public.round_create(text[], int, text, int) from public, anon;
grant execute on function public.round_create(text[], int, text, int) to authenticated;
commit;

notify pgrst, 'reload schema';
