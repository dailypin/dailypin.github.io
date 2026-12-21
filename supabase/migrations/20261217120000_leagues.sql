-- Leagues: private groups of friends with their own daily shot, comments and profile photos.
-- Also comments and profile photos on the open daily shot, behind a switch (app_config.open_social, on to start).
-- Run once in Supabase > SQL Editor (or with the Supabase CLI). It only adds things: the open daily shot
-- (scores, start_shot, submit_shot, retake_shot) is untouched, and the current game ignores all of this.
--
-- How it works:
--   * Anyone signed in can create a league. The game is given a generated code (like BIRDIE-OTTER-42) to share.
--   * Joining needs the code. A league holds up to 50 players; a player can be in up to 10 leagues.
--   * Each league has its own daily shot (one a day, plus one retake paid with a mulligan or an ad), separate
--     from the open shot and from every other league.
--   * Only members see a league, its scores, its comments and its members' profile photos.
--   * The league's owner can remove members, delete any comment in the league, and delete the league.
--     If the owner leaves or deletes their account, the longest-standing member takes over; an empty league is deleted.
--   * The open channel: while app_config.open_social is on, signed-in players can comment on anyone's open shot
--     (and delete their own comments) and everyone signed in can see profile photos. To switch both off for the
--     open channel, leaving them in leagues:
--         update public.app_config set open_social = false;
--     Open comments are then hidden, not deleted; switching it back on brings them back.
--   * Comment moderation (open and leagues):
--       - comments are checked for offensive words and links before they're saved;
--       - anyone who can see a comment can report it; after 3 reports from different players it's hidden;
--       - moderators (profiles.moderator) can delete any open comment and see hidden ones, from inside the game.
--         Make someone a moderator:  update public.profiles set moderator = true where name = 'craig';
--       - stop a player commenting:  update public.profiles set muted = true where name = '...';
--       - reported comments, newest first: select * from public.reported_comments;
--     In a league its owner can also delete any comment and sees hidden ones.

/* ---------- tables ---------- */
create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 30),
  code text not null unique,
  owner uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.league_members (
  league_id uuid not null references public.leagues(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);
create index if not exists league_members_user_idx on public.league_members (user_id);

-- one row per player per league per day; distance is null while the shot is open
create table if not exists public.league_scores (
  id bigint generated always as identity primary key,
  league_id uuid not null references public.leagues(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),
  distance numeric(6,2) check (distance is null or (distance >= 0 and distance < 400)),
  club text check (club is null or char_length(club) <= 12),
  carry numeric(6,1),
  long numeric(6,1),
  side numeric(6,1),
  water boolean not null default false,
  shot jsonb,
  retake text check (retake in ('ad', 'mulligan')),
  retake_started timestamptz,
  token uuid,
  created_at timestamptz not null default now(),
  unique (league_id, user_id, day)
);
create index if not exists league_scores_day_idx on public.league_scores (league_id, day);

create table if not exists public.league_comments (
  id bigint generated always as identity primary key,
  score_id bigint not null references public.league_scores(id) on delete cascade,
  league_id uuid not null references public.leagues(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists league_comments_score_idx on public.league_comments (score_id, created_at);
create index if not exists league_comments_user_idx on public.league_comments (user_id, created_at);

-- failed join attempts, so codes can't be guessed by trying lots of them
create table if not exists public.league_join_tries (
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists league_join_tries_idx on public.league_join_tries (user_id, at);

-- profile photos: the profile stores a version number, bumped on each upload (null = no photo)
alter table public.profiles add column if not exists avatar_v int check (avatar_v is null or avatar_v > 0);
grant update (avatar_v) on public.profiles to authenticated;

-- comments on open daily shots (scores)
create table if not exists public.comments (
  id bigint generated always as identity primary key,
  score_id bigint not null references public.scores(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists comments_score_idx on public.comments (score_id, created_at);
create index if not exists comments_user_idx on public.comments (user_id, created_at);

-- the switch for comments and photos in the open channel
alter table public.app_config add column if not exists open_social boolean not null default true;

/* ---------- helpers (security definer, so policies don't loop through each other) ---------- */
create or replace function public.open_social()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select open_social from public.app_config where id = 1), false);
$$;

create or replace function public.is_league_member(p_league uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid());
$$;

create or replace function public.is_league_owner(p_league uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.leagues where id = p_league and owner = auth.uid());
$$;

-- true if the photo file (<user id>.jpg) is yours, belongs to someone in one of your leagues, or the open channel shows photos
create or replace function public.can_see_avatar(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_name = auth.uid()::text || '.jpg'
      or public.open_social()
      or exists (select 1 from public.league_members a join public.league_members b on b.league_id = a.league_id
                  where a.user_id = auth.uid() and b.user_id::text || '.jpg' = p_name);
$$;

revoke execute on function public.is_league_member(uuid) from public, anon;
revoke execute on function public.is_league_owner(uuid) from public, anon;
revoke execute on function public.can_see_avatar(text) from public, anon;
revoke execute on function public.open_social() from public, anon;
grant execute on function public.open_social() to authenticated;
grant execute on function public.is_league_member(uuid) to authenticated;
grant execute on function public.is_league_owner(uuid) to authenticated;
grant execute on function public.can_see_avatar(text) to authenticated;

/* ---------- who can read what ---------- */
alter table public.leagues enable row level security;
alter table public.league_members enable row level security;
alter table public.league_scores enable row level security;
alter table public.league_comments enable row level security;
alter table public.league_join_tries enable row level security;
alter table public.comments enable row level security;

revoke all on public.leagues, public.league_members, public.league_scores, public.league_comments, public.league_join_tries from anon, authenticated;
grant select on public.leagues, public.league_members to authenticated;
-- everything but the shot's token (only the shooter's phone has that)
grant select (id, league_id, user_id, day, distance, club, carry, long, side, water, shot, retake, retake_started, created_at) on public.league_scores to authenticated;
grant select, delete on public.league_comments to authenticated;
grant insert (score_id, body) on public.league_comments to authenticated;
revoke all on public.comments from anon, authenticated;
grant select, delete on public.comments to authenticated;
grant insert (score_id, body) on public.comments to authenticated;

-- open comments: signed-in players read and post while the switch is on; you can always delete your own
drop policy if exists "open comments readable" on public.comments;
create policy "open comments readable" on public.comments for select to authenticated using (public.open_social());
drop policy if exists "open comment" on public.comments;
create policy "open comment" on public.comments for insert to authenticated with check (user_id = auth.uid() and public.open_social());
drop policy if exists "own open comment delete" on public.comments;
create policy "own open comment delete" on public.comments for delete to authenticated using (user_id = auth.uid());

drop policy if exists "members see league" on public.leagues;
create policy "members see league" on public.leagues for select to authenticated using (public.is_league_member(id));
drop policy if exists "members see members" on public.league_members;
create policy "members see members" on public.league_members for select to authenticated using (public.is_league_member(league_id));
drop policy if exists "members see scores" on public.league_scores;
create policy "members see scores" on public.league_scores for select to authenticated using (public.is_league_member(league_id));
drop policy if exists "members see comments" on public.league_comments;
create policy "members see comments" on public.league_comments for select to authenticated using (public.is_league_member(league_id));
drop policy if exists "members comment" on public.league_comments;
create policy "members comment" on public.league_comments for insert to authenticated
  with check (user_id = auth.uid() and public.is_league_member(league_id));
drop policy if exists "own or owner deletes comment" on public.league_comments;
create policy "own or owner deletes comment" on public.league_comments for delete to authenticated
  using (user_id = auth.uid() or public.is_league_owner(league_id));

create or replace function public.comments_today(p_user uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.league_comments where user_id = p_user and created_at > now() - interval '1 day')
       + (select count(*) from public.comments where user_id = p_user and created_at > now() - interval '1 day');
$$;
revoke execute on function public.comments_today(uuid) from public, anon, authenticated;

-- a comment belongs to its shot's league; trim it, and at most 50 comments per person per day
create or replace function public.league_comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.user_id := auth.uid();
  select league_id into new.league_id from public.league_scores where id = new.score_id and distance is not null;
  if new.league_id is null then raise exception 'That shot can''t be commented on.' using errcode = 'check_violation'; end if;
  if public.comments_today(new.user_id) >= 50 then
    raise exception 'That''s a lot of comments today. Try again tomorrow.' using errcode = 'check_violation';
  end if;
  new.body := btrim(new.body);
  if coalesce((select muted from public.profiles where id = new.user_id), false) then
    raise exception 'You can''t post comments at the moment.' using errcode = 'check_violation';
  end if;
  if public.comment_problem(new.body) is not null then
    raise exception '%', public.comment_problem(new.body) using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists league_comments_guard on public.league_comments;
create trigger league_comments_guard before insert on public.league_comments for each row execute function public.league_comments_guard();

-- an open comment needs a finished shot; the same 50-a-day limit, counted across open and league comments
create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.user_id := auth.uid();
  if not exists (select 1 from public.scores where id = new.score_id and distance is not null) then
    raise exception 'That shot can''t be commented on.' using errcode = 'check_violation';
  end if;
  if public.comments_today(new.user_id) >= 50 then
    raise exception 'That''s a lot of comments today. Try again tomorrow.' using errcode = 'check_violation';
  end if;
  new.body := btrim(new.body);
  if coalesce((select muted from public.profiles where id = new.user_id), false) then
    raise exception 'You can''t post comments at the moment.' using errcode = 'check_violation';
  end if;
  if public.comment_problem(new.body) is not null then
    raise exception '%', public.comment_problem(new.body) using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists comments_guard on public.comments;
create trigger comments_guard before insert on public.comments for each row execute function public.comments_guard();

-- when someone leaves (or their account goes), hand an owner's league to the longest-standing member; delete it if nobody's left
create or replace function public.league_members_after_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare nxt uuid;
begin
  if not exists (select 1 from public.leagues where id = old.league_id) then return null; end if;
  if exists (select 1 from public.leagues where id = old.league_id and (owner is null or owner = old.user_id)) then
    select user_id into nxt from public.league_members where league_id = old.league_id order by joined_at limit 1;
    if nxt is null then delete from public.leagues where id = old.league_id;
    else update public.leagues set owner = nxt where id = old.league_id; end if;
  end if;
  return null;
end $$;
drop trigger if exists league_members_after_delete on public.league_members;
create trigger league_members_after_delete after delete on public.league_members for each row execute function public.league_members_after_delete();

/* ---------- profile photos: a private bucket, only you and your league-mates can see a photo ---------- */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 262144, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 262144, allowed_mime_types = array['image/jpeg'];

drop policy if exists "own avatar insert" on storage.objects;
create policy "own avatar insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name = auth.uid()::text || '.jpg');
drop policy if exists "own avatar update" on storage.objects;
create policy "own avatar update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '.jpg')
  with check (bucket_id = 'avatars' and name = auth.uid()::text || '.jpg');
drop policy if exists "own avatar delete" on storage.objects;
create policy "own avatar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '.jpg');
drop policy if exists "own avatar select" on storage.objects;
drop policy if exists "league avatar select" on storage.objects;
create policy "league avatar select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.can_see_avatar(name));

/* ---------- creating, joining and running a league ---------- */
-- a code like BIRDIE-OTTER-42: about 140,000 combinations, and joining is rate limited
create or replace function public.league_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  a text[] := array['BIRDIE','EAGLE','ALBATROSS','BOGEY','PAR','ACE','CHIP','PUTT','DRIVE','WEDGE','IRON','HYBRID','BUNKER','FAIRWAY','GREEN','ROUGH','DIVOT','TEE','FLAG','PIN','HOOK','SLICE','FADE','DRAW','LINKS','CADDIE','MULLIGAN','DOGLEG','APRON','FRINGE'];
  b text[] := array['OTTER','BADGER','HERON','FALCON','PUFFIN','WALRUS','LLAMA','PANDA','TIGER','WOMBAT','KOALA','MOOSE','BISON','RAVEN','ROBIN','HARE','FOX','LYNX','GECKO','TOUCAN','PENGUIN','BEAVER','STOAT','MAGPIE','PELICAN','CAMEL','ZEBRA','YAK','SQUID','NEWT'];
  c text;
begin
  loop
    c := a[1 + floor(random() * array_length(a, 1))::int] || '-' || b[1 + floor(random() * array_length(b, 1))::int] || '-' || (10 + floor(random() * 90)::int)::text;
    exit when not exists (select 1 from public.leagues where code = c);
  end loop;
  return c;
end $$;
revoke execute on function public.league_code() from public, anon, authenticated;

create or replace function public.create_league(p_name text)
returns public.leagues language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); n text := btrim(coalesce(p_name, '')); l public.leagues;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if char_length(n) < 2 or char_length(n) > 30 then raise exception 'League names are 2 to 30 characters.'; end if;
  -- the username word checks, run over the start and the end of the name
  if public.name_problem(rpad(left(regexp_replace(n, '[^A-Za-z0-9_]', '_', 'g'), 20), greatest(3, char_length(left(n, 20))), '_')) like 'Please pick%'
     or public.name_problem(rpad(right(regexp_replace(n, '[^A-Za-z0-9_]', '_', 'g'), 20), greatest(3, char_length(right(n, 20))), '_')) like 'Please pick%'
    then raise exception 'Please pick a different league name.'; end if;
  if (select count(*) from public.league_members where user_id = uid) >= 10 then raise exception 'You''re in 10 leagues already. Leave one first.'; end if;
  if (select count(*) from public.leagues where owner = uid and created_at > now() - interval '1 day') >= 5 then raise exception 'That''s a lot of new leagues today. Try again tomorrow.'; end if;
  insert into public.leagues (name, code, owner) values (n, public.league_code(), uid) returning * into l;
  insert into public.league_members (league_id, user_id) values (l.id, uid);
  return l;
end $$;

-- a wrong code returns null rather than an error, so the failed try is kept and counts towards the limit
drop function if exists public.join_league(text);
create or replace function public.join_league(p_code text)
returns public.leagues language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c text := upper(regexp_replace(btrim(coalesce(p_code, '')), '[\s_]+', '-', 'g')); l public.leagues;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.league_join_tries where user_id = uid and at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many wrong codes. Try again in an hour.'; end if;
  select * into l from public.leagues where code = c;
  if l.id is null then
    insert into public.league_join_tries (user_id) values (uid);
    return null; end if;
  if exists (select 1 from public.league_members where league_id = l.id and user_id = uid) then return l; end if;
  if (select count(*) from public.league_members where user_id = uid) >= 10 then raise exception 'You''re in 10 leagues already. Leave one first.'; end if;
  if (select count(*) from public.league_members where league_id = l.id) >= 50 then raise exception 'That league is full (50 players).'; end if;
  insert into public.league_members (league_id, user_id) values (l.id, uid);
  return l;
end $$;

-- your scores stay (hidden from the board while you're out), so leaving and rejoining doesn't give a second shot
create or replace function public.leave_league(p_league uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.league_members where league_id = p_league and user_id = auth.uid();
end $$;

create or replace function public.remove_league_member(p_league uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_league_owner(p_league) then raise exception 'Only the league''s owner can remove players.'; end if;
  if p_user = auth.uid() then raise exception 'Use Leave league to leave your own league.'; end if;
  delete from public.league_members where league_id = p_league and user_id = p_user;
end $$;

create or replace function public.delete_league(p_league uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_league_owner(p_league) then raise exception 'Only the league''s owner can delete it.'; end if;
  delete from public.leagues where id = p_league;
end $$;

/* ---------- the league's daily shot: the same rules as the open one ---------- */
create or replace function public.league_start_shot(p_league uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := (now() at time zone 'utc')::date; tok uuid := gen_random_uuid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if not public.is_league_member(p_league) then raise exception 'You''re not in that league.'; end if;
  insert into public.league_scores (league_id, user_id, day, token) values (p_league, uid, d, tok)
  on conflict (league_id, user_id, day) do nothing;
  if not found then raise exception 'You''ve already started today''s shot in this league.'; end if;
  return tok;
end $$;

create or replace function public.league_retake_shot(p_league uuid, p_via text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := (now() at time zone 'utc')::date; s public.league_scores; tok uuid := gen_random_uuid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_via is null or p_via not in ('ad', 'mulligan') then raise exception 'bad retake'; end if;
  if not public.is_league_member(p_league) then raise exception 'You''re not in that league.'; end if;
  select * into s from public.league_scores where league_id = p_league and user_id = uid and day = d for update;
  if s.id is null then raise exception 'take your shot first'; end if;
  if s.retake is not null then raise exception 'retake already used today'; end if;
  if s.distance is null and s.created_at > now() - interval '10 minutes' then raise exception 'your shot is still open'; end if;
  if p_via = 'ad' and not coalesce((select ads_on from public.app_config where id = 1), false) then raise exception 'ads are off'; end if;
  if p_via = 'mulligan' then
    update public.profiles set mulligans = mulligans - 1 where id = uid and mulligans > 0;
    if not found then raise exception 'no mulligans left'; end if;
  end if;
  update public.league_scores set retake = p_via, retake_started = now(), token = tok where id = s.id;
  return tok;
end $$;

create or replace function public.league_submit_shot(p_league uuid, p_token uuid, p_distance numeric, p_club text, p_carry numeric, p_long numeric, p_side numeric,
                                                     p_water boolean default false, p_shot jsonb default null)
returns public.league_scores language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := (now() at time zone 'utc')::date; r public.league_scores;
  rec jsonb := case when p_shot is not null and jsonb_typeof(p_shot) = 'object' and octet_length(p_shot::text) <= 8000 then p_shot end;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_token is null then raise exception 'shot already used'; end if;
  if p_distance is null or p_distance < 0 or p_distance >= 400 then raise exception 'bad distance'; end if;
  update public.league_scores set distance = round(p_distance, 2), club = left(p_club, 12), carry = p_carry, long = p_long, side = p_side,
         water = coalesce(p_water, false), shot = rec, retake_started = null, token = null
   where league_id = p_league and user_id = uid and day = d and token = p_token
     and ((distance is null and created_at > now() - interval '10 minutes')
          or retake_started > now() - interval '10 minutes')
   returning * into r;
  if r.id is null then
    if exists (select 1 from public.league_scores where league_id = p_league and user_id = uid and day = d and token = p_token)
      then raise exception 'shot expired'; else raise exception 'shot already used'; end if;
  end if;
  if r.distance < 0.6 and not r.water then update public.profiles set mulligans = mulligans + 1 where id = uid; end if;
  return r;
end $$;

revoke execute on function public.create_league(text), public.join_league(text), public.leave_league(uuid), public.remove_league_member(uuid, uuid),
  public.delete_league(uuid), public.league_start_shot(uuid), public.league_retake_shot(uuid, text),
  public.league_submit_shot(uuid, uuid, numeric, text, numeric, numeric, numeric, boolean, jsonb) from public, anon;

/* ---------- comment moderation ---------- */
alter table public.profiles add column if not exists moderator boolean not null default false;
alter table public.profiles add column if not exists muted boolean not null default false;
alter table public.comments add column if not exists hidden boolean not null default false;
alter table public.league_comments add column if not exists hidden boolean not null default false;

create table if not exists public.comment_reports (
  kind text not null check (kind in ('open', 'league')),
  comment_id bigint not null,
  reporter uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (kind, comment_id, reporter)
);
alter table public.comment_reports enable row level security;
revoke all on public.comment_reports from anon, authenticated;

create or replace function public.is_moderator()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select moderator from public.profiles where id = auth.uid()), false);
$$;
revoke execute on function public.is_moderator() from public, anon;
grant execute on function public.is_moderator() to authenticated;

-- null if the comment's fine, otherwise the reason. Checked word by word (after undoing number swaps like sh1t),
-- so ordinary words that happen to contain a rude one across a space are fine. Links aren't allowed (spam).
create or replace function public.comment_problem(p_body text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  b text := lower(coalesce(p_body, ''));
  toks text[] := '{}';
  w text;
  run text := '';
begin
  if b ~ '(https?://|www\.|\m[a-z0-9-]+\.(com|net|org|io|co|uk|ru|xyz|ly|gg|me|tv|app|link)\M)' then
    return 'Links aren''t allowed in comments.';
  end if;
  -- split into words; letters spelt out one by one (f u c k) are joined back into a word
  foreach w in array regexp_split_to_array(translate(b, '0134578@$', 'oieastbas'), '[^a-z]+') || array['']::text[] loop
    if char_length(w) = 1 then run := run || w; continue; end if;
    if char_length(run) > 1 then toks := toks || run; end if;
    run := '';
    if w <> '' then toks := toks || w; end if;
  end loop;
  foreach w in array toks loop
    continue when w in ('scunthorpe','shiitake','penistone','cockburn','dickens','dickinson');
    if w ~ '(f+u+c+k|f+c+u+k|f+u+k+(e|i|a|s|$)|s+h+i+t|c+u+n+t|n+i+g+g|n+i+g+(a|e+r)|b+i+t+c+h|w+h+o+r+e|s+l+u+t|w+a+n+k|t+w+a+t|b+o+l+l+o+c+k|b+a+s+t+a+r+d|p+u+s+s+y|p+o+r+n|r+e+t+a+r+d|s+p+a+s+t+i+c|s+p+a+z|c+h+i+n+k|t+r+a+n+n+y|f+a+g+g?o+t|p+e+n+i+s|v+a+g+i+n+a|d+i+l+d+o|h+i+t+l+e+r)'
       or w in ('ass','arse','cum','tit','tits','cock','dick','rape','rapist','raped','paki','spic','kike','dyke','fag','fags','coon','clit','pedo','paedo','nonce','nob','knob','prick','homo','kys','nazi')
    then return 'Please keep comments friendly. That one isn''t allowed.'; end if;
  end loop;
  return null;
end $$;

-- report a comment you can see (not your own). After 3 different players report it, it's hidden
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
  end if;
  if who is null then raise exception 'That comment isn''t there any more.'; end if;
  if who = auth.uid() then raise exception 'You can delete your own comment instead.'; end if;
  insert into public.comment_reports (kind, comment_id, reporter) values (p_kind, p_id, auth.uid()) on conflict do nothing;
  select count(*) into n from public.comment_reports where kind = p_kind and comment_id = p_id;
  if n >= 3 then
    if p_kind = 'open' then update public.comments set hidden = true where id = p_id;
    else update public.league_comments set hidden = true where id = p_id; end if;
  end if;
end $$;
revoke execute on function public.report_comment(text, bigint) from public, anon;
grant execute on function public.report_comment(text, bigint) to authenticated;

-- hidden comments: only their writer (who isn't told), moderators (open) or the league's owner still see them
drop policy if exists "open comments readable" on public.comments;
create policy "open comments readable" on public.comments for select to authenticated
  using (public.open_social() and (not hidden or user_id = auth.uid() or public.is_moderator()));
drop policy if exists "own open comment delete" on public.comments;
create policy "own open comment delete" on public.comments for delete to authenticated
  using (user_id = auth.uid() or public.is_moderator());
drop policy if exists "members see comments" on public.league_comments;
create policy "members see comments" on public.league_comments for select to authenticated
  using (public.is_league_member(league_id) and (not hidden or user_id = auth.uid() or public.is_league_owner(league_id)));
grant select (moderator) on public.profiles to authenticated;

-- for Craig: reported comments with their text, writer and number of reports (only visible in the dashboard)
create or replace view public.reported_comments as
  select r.kind, r.comment_id, count(*) as reports, max(r.created_at) as last_report,
         coalesce(o.body, l.body) as body, p.name as written_by, coalesce(o.hidden, l.hidden) as hidden
    from public.comment_reports r
    left join public.comments o on r.kind = 'open' and o.id = r.comment_id
    left join public.league_comments l on r.kind = 'league' and l.id = r.comment_id
    left join public.profiles p on p.id = coalesce(o.user_id, l.user_id)
   where coalesce(o.id, l.id) is not null
   group by r.kind, r.comment_id, o.body, l.body, p.name, o.hidden, l.hidden
   order by max(r.created_at) desc;
revoke all on public.reported_comments from anon, authenticated;

grant execute on function public.create_league(text), public.join_league(text), public.leave_league(uuid), public.remove_league_member(uuid, uuid),
  public.delete_league(uuid), public.league_start_shot(uuid), public.league_retake_shot(uuid, text),
  public.league_submit_shot(uuid, uuid, numeric, text, numeric, numeric, numeric, boolean, jsonb) to authenticated;

notify pgrst, 'reload schema';
