-- Comments on each day's shots, and profile pictures.
-- Run once in Supabase > SQL Editor (or with the Supabase CLI).

/* ---------- profile pictures ----------
   The photo lives in the public "avatars" bucket at <user id>.jpg. The profile only stores a version
   number (bumped on every upload, so phones fetch the new one); null means no photo.
   The game builds the address itself, so a profile can never point at someone else's file or another site. */
alter table public.profiles add column if not exists avatar_v int check (avatar_v is null or avatar_v > 0);
grant update (avatar_v) on public.profiles to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 262144, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 262144, allowed_mime_types = array['image/jpeg'];

-- you can only add, replace or remove your own photo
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
-- needed so an upload can replace the old photo (upsert reads the existing row first)
drop policy if exists "own avatar select" on storage.objects;
create policy "own avatar select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name = auth.uid()::text || '.jpg');

/* ---------- comments ----------
   Any signed-in player can read and post comments on a shot, and delete their own.
   They go when the shot or the account goes. */
create table if not exists public.comments (
  id bigint generated always as identity primary key,
  score_id bigint not null references public.scores(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists comments_score_idx on public.comments (score_id, created_at);
create index if not exists comments_user_idx on public.comments (user_id, created_at);

alter table public.comments enable row level security;
-- signed-out visitors may ask (the leaderboard counts comments) but the policy below shows them none
revoke all on public.comments from anon;
grant select on public.comments to anon;
grant select, delete on public.comments to authenticated;
grant insert (score_id, body) on public.comments to authenticated;

drop policy if exists "comments readable" on public.comments;
create policy "comments readable" on public.comments for select to authenticated using (true);
drop policy if exists "own comment insert" on public.comments;
create policy "own comment insert" on public.comments for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own comment delete" on public.comments;
create policy "own comment delete" on public.comments for delete to authenticated using (user_id = auth.uid());

-- a simple guard against floods: at most 50 comments per person per day
create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.comments where user_id = new.user_id and created_at > now() - interval '1 day') >= 50 then
    raise exception 'That''s a lot of comments today. Try again tomorrow.' using errcode = 'check_violation';
  end if;
  new.body := btrim(new.body);
  return new;
end $$;
drop trigger if exists comments_guard on public.comments;
create trigger comments_guard before insert on public.comments for each row execute function public.comments_guard();
