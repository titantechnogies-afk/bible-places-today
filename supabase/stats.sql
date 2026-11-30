-- Just One More Lord — public member count for the home screen.
-- Supabase → your project → SQL Editor → New query → paste all of this → Run. Safe to run again.
-- Returns only three numbers: everyone who has signed up, how many joined in the last 7 days, and how many are online now
-- (the app was open in the last 3 minutes). No names, emails or other details.
create or replace function public.member_count() returns json
language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'members', (select count(*) from auth.users),
    'week', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'online', (select count(*) from public.profiles where last_seen > now() - interval '3 minutes'));
$$;
revoke all on function public.member_count() from public;
grant execute on function public.member_count() to anon, authenticated;
