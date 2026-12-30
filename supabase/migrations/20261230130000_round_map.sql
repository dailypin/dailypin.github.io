-- Where everyone's balls are in a round (a table, a map and a 3D view), and comments on any shot, before or after it's hit.
-- Run once in Supabase > SQL Editor BEFORE the game update goes live (until it's run, the game shows the old waiting screen).
-- It only adds things, and rounds already being played get the map too. Safe to run more than once. No functions need redeploying.
--
--   * Everyone in the round sees every ball as soon as it's hit, before or after they've played. Invited players see them once they've said yes.
--   * You can comment on a shot that's been hit, or on the next one a player has to hit. It stays with that shot once they've hit it.
--   * Only players in the round see its comments. They go through the same checks as the others: rude words, links, 50 a day, and muted players.
--   * A round has four players at most, so one report hides a comment (it takes three on the open boards). Reports show in public.reported_comments.
begin;

create table if not exists public.round_comments (
  id bigint generated always as identity primary key,
  round_id uuid not null references public.rounds(id) on delete cascade,
  side text not null, hole smallint not null, turn smallint not null,                                               -- the shot it's about, hit or not
  ball uuid not null references public.profiles(id) on delete cascade,                                              -- whose shot
  user_id uuid not null references public.profiles(id) on delete cascade,                                           -- who wrote it
  body text not null check (char_length(body) between 1 and 280),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists round_comments_ball_idx on public.round_comments (round_id, side, hole, turn, ball);
create index if not exists round_comments_user_idx on public.round_comments (user_id, created_at);
create index if not exists round_comments_whose_idx on public.round_comments (ball);
alter table public.round_comments enable row level security;
revoke all on public.round_comments from public, anon, authenticated;   -- only through the functions below

/* ---------- helper, not callable from the game ---------- */
-- is this player in the round? (someone who has left can still look back at it)
create or replace function public.round_sees(p_user uuid, p_round uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.round_players where round_id = p_round and user_id = p_user and status in ('in', 'left'));
$$;

-- the next shot everyone has to hit: a player who's in and hasn't finished. In a team, one who hasn't hit the shot the team is on
create or replace function public.round_next(p_round uuid)
returns table (u uuid, side text, hole int, turn int) language sql stable security definer set search_path = '' as $$
  select x.user_id, x.side, x.hole, x.turn from (
    select p.user_id, k.side, n.hole, coalesce(s.turn, 0)::int as turn from public.rounds r
      join public.round_players p on p.round_id = r.id and p.status = 'in'
     cross join lateral (select case when r.kind = 'stroke' then p.user_id::text else p.team::text end as side) k
     cross join lateral (select count(*)::int + 1 as hole from public.round_scores d where d.round_id = r.id and d.side = k.side and d.done) n
      left join public.round_scores s on s.round_id = r.id and s.side = k.side and s.hole = n.hole
     where r.id = p_round and r.status = 'active' and n.hole <= r.holes) x
   where not exists (select 1 from public.round_hits h where h.round_id = p_round and h.side = x.side and h.hole = x.hole and h.turn = x.turn and h.user_id = x.user_id);
$$;

/* ---------- what the game calls ---------- */
-- every ball on a hole, in the order they were hit, and the comments on them
create or replace function public.round_balls(p_round uuid, p_hole int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if not public.round_sees(uid, p_round) then raise exception 'That round isn''t there any more.'; end if;
  return jsonb_build_object(
    'balls', coalesce((select jsonb_agg(jsonb_build_object('u', h.user_id, 'side', h.side, 'turn', h.turn, 'shots', h.shots, 'dist', h.dist, 'holed', h.holed, 'done', h.done, 'b', h.state->'b', 'l', h.state->>'l', 'c', h.state->>'c') order by h.turn, h.created_at)
        from public.round_hits h where h.round_id = p_round and h.hole = p_hole), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'u', c.ball, 'side', c.side, 'turn', c.turn, 'by', c.user_id, 'name', f.name, 'avatar_v', f.avatar_v, 'body', c.body, 'at', c.created_at,
               'pre', not exists (select 1 from public.round_hits h where h.round_id = c.round_id and h.side = c.side and h.hole = c.hole and h.turn = c.turn and h.user_id = c.ball and h.created_at <= c.created_at)) order by c.created_at, c.id)
        from public.round_comments c join public.profiles f on f.id = c.user_id
       where c.round_id = p_round and c.hole = p_hole and (not c.hidden or c.user_id = uid)), '[]'::jsonb));
end $$;

create or replace function public.round_comment(p_round uuid, p_hole int, p_side text, p_turn int, p_ball uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); t text := btrim(coalesce(p_body, ''));
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.round_players where round_id = p_round and user_id = uid and status = 'in') then raise exception 'You''re not in this round.'; end if;
  if not exists (select 1 from public.round_hits where round_id = p_round and side = p_side and hole = p_hole and turn = p_turn and user_id = p_ball)
     and not exists (select 1 from public.round_next(p_round) n where n.side = p_side and n.hole = p_hole and n.turn = p_turn and n.u = p_ball) then raise exception 'That shot can''t be commented on.'; end if;
  if char_length(t) not between 1 and 280 then raise exception 'Comments can be up to 280 characters.'; end if;
  if public.comments_today(uid) >= 50 then raise exception 'That''s a lot of comments today. Try again tomorrow.'; end if;
  if coalesce((select muted from public.profiles where id = uid), false) then raise exception 'You can''t post comments at the moment.'; end if;
  if public.comment_problem(t) is not null then raise exception '%', public.comment_problem(t); end if;
  insert into public.round_comments (round_id, side, hole, turn, ball, user_id, body) values (p_round, p_side, p_hole, p_turn, p_ball, uid, t);
  return public.round_balls(p_round, p_hole);
end $$;

create or replace function public.round_comment_delete(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.round_comments where id = p_id and user_id = auth.uid();
  if not found then raise exception 'That comment isn''t there any more.'; end if;
end $$;

/* ---------- the shared comment rules, now counting rounds too ---------- */
create or replace function public.comments_today(p_user uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.league_comments where user_id = p_user and created_at > now() - interval '1 day')
       + (select count(*) from public.comments where user_id = p_user and created_at > now() - interval '1 day')
       + (select count(*) from public.round_comments where user_id = p_user and created_at > now() - interval '1 day');
$$;

alter table public.comment_reports drop constraint if exists comment_reports_kind_check;
alter table public.comment_reports add constraint comment_reports_kind_check check (kind in ('open', 'league', 'round'));

create or replace function public.report_comment(p_kind text, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare who uuid; lg uuid; n int;
begin
  if auth.uid() is null then raise exception 'Sign in to report comments.'; end if;
  if p_kind = 'open' then
    select user_id into who from public.comments where id = p_id and public.open_social();
  elsif p_kind = 'league' then
    select user_id, league_id into who, lg from public.league_comments where id = p_id;
    if lg is not null and not public.is_league_member(lg) then who := null; end if;
  elsif p_kind = 'round' then
    select user_id into who from public.round_comments c where c.id = p_id and public.round_sees(auth.uid(), c.round_id);
  end if;
  if who is null then raise exception 'That comment isn''t there any more.'; end if;
  if who = auth.uid() then raise exception 'You can delete your own comment instead.'; end if;
  insert into public.comment_reports (kind, comment_id, reporter) values (p_kind, p_id, auth.uid()) on conflict do nothing;
  if p_kind = 'round' then update public.round_comments set hidden = true where id = p_id; return; end if;
  select count(*) into n from public.comment_reports where kind = p_kind and comment_id = p_id;
  if n >= 3 then
    if p_kind = 'open' then update public.comments set hidden = true where id = p_id;
    else update public.league_comments set hidden = true where id = p_id; end if;
  end if;
end $$;

create or replace view public.reported_comments as
  select r.kind, r.comment_id, count(*) as reports, max(r.created_at) as last_report,
         coalesce(o.body, l.body, d.body) as body, p.name as written_by, coalesce(o.hidden, l.hidden, d.hidden) as hidden
    from public.comment_reports r
    left join public.comments o on r.kind = 'open' and o.id = r.comment_id
    left join public.league_comments l on r.kind = 'league' and l.id = r.comment_id
    left join public.round_comments d on r.kind = 'round' and d.id = r.comment_id
    left join public.profiles p on p.id = coalesce(o.user_id, l.user_id, d.user_id)
   where coalesce(o.id, l.id, d.id) is not null
   group by r.kind, r.comment_id, o.body, l.body, d.body, p.name, o.hidden, l.hidden, d.hidden
   order by max(r.created_at) desc;
revoke all on public.reported_comments from anon, authenticated;

revoke execute on function public.round_sees(uuid, uuid), public.round_next(uuid), public.comments_today(uuid) from public, anon, authenticated;
revoke execute on function public.round_balls(uuid, int), public.round_comment(uuid, int, text, int, uuid, text), public.round_comment_delete(bigint), public.report_comment(text, bigint) from public, anon;
grant execute on function public.round_balls(uuid, int), public.round_comment(uuid, int, text, int, uuid, text), public.round_comment_delete(bigint), public.report_comment(text, bigint) to authenticated;
commit;

notify pgrst, 'reload schema';
