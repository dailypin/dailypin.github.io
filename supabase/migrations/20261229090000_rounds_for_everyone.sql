-- Opens Rounds (and 1v1) to everyone, not only testers.
-- Run once in Supabase > SQL Editor, AFTER 20261228160000_rounds.sql and once the game update with the tabs is live.
-- Players see the Rounds tab the next time they open the game. Nothing needs redeploying.
-- Close it again:  update public.app_config set matches_open = false where id = 1;
do $$
begin
  if to_regprocedure('public.round_list()') is null then
    raise exception 'Run 20261228160000_rounds.sql first.';
  end if;
  update public.app_config set matches_open = true where id = 1;
  if not found then raise exception 'app_config has no row with id 1, so nothing was changed.'; end if;
end $$;
