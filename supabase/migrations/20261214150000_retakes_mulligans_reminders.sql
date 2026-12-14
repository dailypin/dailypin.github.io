-- Retakes, mulligans, the practice limit and daily reminders.

-- 1) Game settings the page reads. Turn ads on later with:
--    update public.app_config set ads_on = true;
create table if not exists public.app_config (
  id int primary key default 1 check (id = 1),
  ads_on boolean not null default false,
  free_practice int not null default 3 check (free_practice between 0 and 50)
);
insert into public.app_config (id) values (1) on conflict (id) do nothing;
alter table public.app_config enable row level security;
drop policy if exists "config readable" on public.app_config;
create policy "config readable" on public.app_config for select using (true);
revoke insert, update, delete on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;

-- 2) Mulligans: earned by holing the daily shot, spent on a free retake.
alter table public.profiles add column if not exists mulligans int not null default 0 check (mulligans >= 0);
-- Players can still pick and change their name, but can't edit their mulligan count.
revoke insert, update on public.profiles from anon, authenticated;
grant insert (id, name), update (id, name) on public.profiles to authenticated;

-- 3) One retake a day. The original score stays on the board until the retake posts;
--    if the retake is never finished, the original score stands.
alter table public.scores add column if not exists retake text check (retake in ('ad', 'mulligan'));
alter table public.scores add column if not exists retake_started timestamptz;

create or replace function public.retake_shot(p_via text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := (now() at time zone 'utc')::date; s public.scores; tok uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_via is null or p_via not in ('ad', 'mulligan') then raise exception 'bad retake'; end if;
  select * into s from public.scores where user_id = uid and day = d for update;
  if s.id is null then raise exception 'take your shot first'; end if;
  if s.retake is not null then raise exception 'retake already used today'; end if;
  if s.distance is null and s.created_at > now() - interval '10 minutes' then raise exception 'your shot is still open'; end if;
  if p_via = 'ad' and not coalesce((select ads_on from public.app_config where id = 1), false) then raise exception 'ads are off'; end if;
  if p_via = 'mulligan' then
    update public.profiles set mulligans = mulligans - 1 where id = uid and mulligans > 0;
    if not found then raise exception 'no mulligans left'; end if;
  end if;
  update public.scores set retake = p_via, retake_started = now() where id = s.id;
  delete from public.shot_tokens where user_id = uid and day = d;
  insert into public.shot_tokens (user_id, day) values (uid, d) returning token into tok;
  return tok;
end $$;

-- submit_shot: also accepts an open retake, and a hole-in-one earns a mulligan.
create or replace function public.submit_shot(p_token uuid, p_distance numeric, p_club text, p_carry numeric, p_long numeric, p_side numeric)
returns public.scores language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := (now() at time zone 'utc')::date; r public.scores;
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from public.shot_tokens where user_id = uid and day = d and token = p_token;
  if not found then raise exception 'shot already used'; end if;
  if p_distance is null or p_distance < 0 or p_distance >= 400 then raise exception 'bad distance'; end if;
  update public.scores set distance = round(p_distance, 2), club = left(p_club, 12), carry = p_carry, long = p_long, side = p_side, retake_started = null
   where user_id = uid and day = d
     and ((distance is null and created_at > now() - interval '10 minutes')
          or retake_started > now() - interval '10 minutes')
   returning * into r;
  if r.id is null then raise exception 'shot expired'; end if;
  if r.distance < 0.6 then update public.profiles set mulligans = mulligans + 1 where id = uid; end if;
  return r;
end $$;

revoke execute on function public.retake_shot(text) from public, anon;
grant execute on function public.retake_shot(text) to authenticated;
revoke execute on function public.submit_shot(uuid, numeric, text, numeric, numeric, numeric) from public, anon;
grant execute on function public.submit_shot(uuid, numeric, text, numeric, numeric, numeric) to authenticated;

-- 4) Daily reminders: one row per phone that turned reminders on.
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 then raise exception 'bad endpoint'; end if;
  insert into public.push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, uid, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = uid, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create or replace function public.remove_push(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke execute on function public.save_push(text, text, text) from public, anon;
grant execute on function public.save_push(text, text, text) to authenticated;
revoke execute on function public.remove_push(text) from public, anon;
grant execute on function public.remove_push(text) to authenticated;
