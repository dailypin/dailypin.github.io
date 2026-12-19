-- Also catch dick, cock and prick run together with other words (morganbigdick),
-- while letting real names and words through (Dickens, Hitchcock, cocktail).
create or replace function public.name_problem(p_name text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  n text := coalesce(p_name, '');
  -- letters only, lower case, common number swaps undone (sh1t -> shit, a55 -> ass)
  j text := regexp_replace(translate(lower(n), '0134578', 'oieastb'), '[^a-z]', '', 'g');
  -- separate words: split on _, numbers and CamelCase (CraigSucks -> craig, sucks)
  words text[] := string_to_array(trim(lower(regexp_replace(regexp_replace(n, '([a-z])([A-Z])', '\1 \2', 'g'), '[^A-Za-z]+', ' ', 'g'))), ' ');
  -- number swaps undone but word breaks kept (so medic_kev is fine), with harmless names and words taken out
  k text := regexp_replace(
    lower(regexp_replace(translate(n, '0134578', 'oieastb'), '([a-z])([A-Z])', '\1_\2', 'g')),
    '(dickens|dickenson|dickinson|dickson|dickerson|dickie|dickey|dickman|riddick|addick|hitchcock|peacock|hancock|woodcock|babcock|alcock|adcock|pocock|laycock|leacock|wilcock|simcock|moorcock|glasscock|shuttlecock|weathercock|cocktail|cockburn|cockney|cockpit|cockatoo|cockatiel|cocker|cockroach|cockcroft|cockle|prickl|prickett)', '_', 'g');
  w text;
begin
  if n !~ '^[A-Za-z0-9_]{3,20}$' then return 'Usernames are 3 to 20 letters, numbers or _ (no spaces).'; end if;
  if j ~ '(dailypin|admin|moderator)' then return 'That username is reserved. Please pick another.'; end if;
  -- offensive anywhere in the name, even run together or with repeated letters
  if j ~ '(f+u+c+k|f+c+u+k|f+u+k+(e|i|a|s|$)|s+h+i+t|c+u+n+t|n+i+g+g|n+i+g+(a|e+r)|b+i+t+c+h|w+h+o+r+e|s+l+u+t|p+i+s+s|w+a+n+k|t+w+a+t|b+o+l+l+o+c+k|b+a+s+t+a+r+d|p+u+s+s+y|p+o+r+n|n+a+z+i|h+i+t+l+e+r|r+e+t+a+r+d|s+p+a+s+t+i+c|s+p+a+z|c+h+i+n+k|t+r+a+n+n+y|f+a+g+g?o+t|p+e+n+i+s|v+a+g+i+n+a|d+i+l+d+o|b+u+t+t+h+o+l+e|a+s+s+h+o+l+e|a+r+s+e+h+o+l+e|j+i+z+z|b+o+o+b|n+o+n+c+e|p+a+e+d+o|p+e+d+o+p+h+i+l|m+o+t+h+e+r+f|c+u+m+s+h+o+t|b+e+l+l+e+n+d|k+n+o+b+h+e+a+d|d+i+c+k+h+e+a+d|s+u+c+k|d+o+u+c+h+e|s+k+a+n+k|t+o+s+s+e+r|m+i+n+g+e)'
    then return 'Please pick a different username. That one isn''t allowed.'; end if;
  if k ~ '(d+i+c+k|c+o+c+k|p+r+i+c+k)' then return 'Please pick a different username. That one isn''t allowed.'; end if;
  -- offensive as a whole word only (so names like Sussex are fine)
  foreach w in array coalesce(words, '{}') loop
    if w in ('ass','arse','cum','tit','tits','cock','dick','rape','rapist','paki','spic','kike','dyke','fag','coon','clit','sex','sexy','pedo','hoe','nob','knob','prick','homo','kys','die','kill','nazi','isis') then
      return 'Please pick a different username. That one isn''t allowed.'; end if;
    if w in ('admin','administrator','moderator','mod','dailypin','official','support','staff','system','anthropic','claude') then
      return 'That username is reserved. Please pick another.'; end if;
  end loop;
  return null;
end $$;
