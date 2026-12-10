-- Daily nearest the pin: run this once in Supabase > SQL Editor.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null unique check (char_length(name) between 2 and 20),
  created_at timestamptz not null default now()
);

create table if not exists public.scores (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),
  distance numeric(6,2) not null check (distance >= 0 and distance < 400),
  club text not null check (char_length(club) <= 12),
  carry numeric(6,1),
  long numeric(6,1),
  side numeric(6,1),
  created_at timestamptz not null default now(),
  unique (user_id, day)
);

alter table public.profiles enable row level security;
alter table public.scores enable row level security;

-- Anyone can read names and scores (for the leaderboard).
drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select using (true);
drop policy if exists "scores readable" on public.scores;
create policy "scores readable" on public.scores for select using (true);

-- You can only create and rename your own profile.
drop policy if exists "own profile insert" on public.profiles;
create policy "own profile insert" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- One score per person per UTC day, only for today, never edited or deleted.
drop policy if exists "own score today" on public.scores;
create policy "own score today" on public.scores for insert to authenticated
  with check (user_id = auth.uid() and day = ((now() at time zone 'utc')::date));
