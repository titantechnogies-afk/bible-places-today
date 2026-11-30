-- Just One More Lord — the 'online now' number for the home screen.
-- Supabase → your project → SQL Editor → New query → paste all of this → Run. Safe to run again.
-- Returns one number only: how many people are online now (the app was open in the last 3 minutes).
-- Who has joined, and how many, is private and never returned. No names, emails or other details.
create or replace function public.member_count() returns json
language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'online', (select count(*) from public.profiles where last_seen > now() - interval '3 minutes'));
$$;
revoke all on function public.member_count() from public;
grant execute on function public.member_count() to anon, authenticated;
