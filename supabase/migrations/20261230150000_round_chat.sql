-- One chat for the whole round, in place of comments on single shots. @name sends that player a notification.
-- Run once in Supabase > SQL Editor AFTER 20261230130000_round_map.sql and BEFORE the game update goes live (until it's run, the game leaves the chat out).
-- It only adds things: copies of the game that are still open on the older page keep working, and anything written there shows in the chat too.
-- Safe to run more than once. No functions need redeploying.
--
--   * Messages are kept in round_comments, with no shot against them. The same checks apply: rude words, links, 50 a day, and muted players.
--   * Anyone who has said yes can read and write, from before it starts until after it's finished. Someone who has left can still read it.
--   * Reporting and deleting are the same as before (report_comment 'round', round_comment_delete).
begin;

alter table public.round_comments alter column side drop not null, alter column hole drop not null, alter column turn drop not null, alter column ball drop not null;
create index if not exists round_comments_round_idx on public.round_comments (round_id, created_at);

create or replace function public.round_chat(p_round uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if not public.round_sees(uid, p_round) then raise exception 'That round isn''t there any more.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'by', m.user_id, 'name', f.name, 'avatar_v', f.avatar_v, 'body', m.body, 'at', m.created_at) order by m.created_at, m.id)
    from (select c.* from public.round_comments c where c.round_id = p_round and (not c.hidden or c.user_id = uid) order by c.created_at desc, c.id desc limit 200) m
    join public.profiles f on f.id = m.user_id), '[]'::jsonb);
end $$;

create or replace function public.round_say(p_round uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); t text := btrim(coalesce(p_body, '')); me text; p record;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.round_players where round_id = p_round and user_id = uid and status = 'in') then raise exception 'You''re not in this round.'; end if;
  if char_length(t) not between 1 and 280 then raise exception 'Messages can be up to 280 characters.'; end if;
  if public.comments_today(uid) >= 50 then raise exception 'That''s a lot of messages today. Try again tomorrow.'; end if;
  if coalesce((select muted from public.profiles where id = uid), false) then raise exception 'You can''t send messages at the moment.'; end if;
  if public.comment_problem(t) is not null then raise exception '%', public.comment_problem(t); end if;
  insert into public.round_comments (round_id, user_id, body) values (p_round, uid, t);
  select name into me from public.profiles where id = uid;
  -- @name: tell them, unless they have the round open (round_push checks). The name has to end there, so @sam isn't @sammy
  for p in select q.user_id, lower(f.name) as n from public.round_players q join public.profiles f on f.id = q.user_id where q.round_id = p_round and q.status = 'in' and q.user_id <> uid loop
    if lower(t) ~ ('@' || regexp_replace(p.n, '([^a-z0-9_])', '\\\1', 'g') || '($|[^a-z0-9_])') then
      perform public.round_push(p.user_id, p_round, me || ' mentioned you', left(t, 120)); end if;
  end loop;
  return public.round_chat(p_round);
end $$;

revoke execute on function public.round_chat(uuid), public.round_say(uuid, text) from public, anon;
grant execute on function public.round_chat(uuid), public.round_say(uuid, text) to authenticated;
commit;

notify pgrst, 'reload schema';
