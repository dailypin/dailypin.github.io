-- Testers see new game modes before everyone else. Only the owner can set this
-- (players can only change their own name: see the column grants on profiles).
alter table public.profiles add column if not exists tester boolean not null default false;
update public.profiles set tester = true where name = 'pdog';
