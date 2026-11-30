-- Just One More Lord — private messages between friends, member profiles and safety (delete account, terms, reports, admin hide).
-- Supabase → your project → SQL Editor → New query → paste all of this → Run. Safe to run again.
-- Needs activate-all.sql (or setup.sql + community.sql + help.sql) first.
-- Rules: only friends can message each other; nobody can message someone who blocked them;
-- people can only read their own conversations; reported messages go to the app admins (Help messages screen).

-- 1) Tables
alter table public.profiles add column if not exists suspended boolean not null default false;
alter table public.profiles add column if not exists terms_at timestamptz;
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  verse_ref text check (verse_ref is null or char_length(verse_ref) <= 80),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed boolean not null default false,
  hidden_for uuid[] not null default '{}'
);
create index if not exists messages_pair_idx on public.messages (least(sender, recipient), greatest(sender, recipient), created_at desc);
create index if not exists messages_unread_idx on public.messages (recipient) where read_at is null;

create table if not exists public.user_blocks (
  blocker uuid not null references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  message uuid references public.messages(id) on delete set null,
  reporter uuid not null references auth.users(id) on delete cascade,
  reported uuid references auth.users(id) on delete set null,
  body text,
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'done'))
);

-- Everything goes through the functions below; the tables themselves are closed to the website.
alter table public.messages enable row level security;
alter table public.user_blocks enable row level security;
alter table public.message_reports enable row level security;
revoke all on public.messages, public.user_blocks, public.message_reports from anon, authenticated;

-- 2) Helpers
create or replace function public.jom_are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from friendships f where f.status = 'accepted'
    and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a)));
$$;
create or replace function public.jom_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;
revoke all on function public.jom_are_friends(uuid, uuid), public.jom_blocked(uuid, uuid) from public, anon, authenticated;

-- 3) Send a message (text and/or a verse card)
create or replace function public.send_message(p_to uuid, p_body text, p_ref text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); new_id uuid; b text := trim(coalesce(p_body, ''));
begin
  if me is null then raise exception 'Please sign in first'; end if;
  if p_to = me then raise exception 'You cannot message yourself'; end if;
  if b = '' then raise exception 'Write a message first'; end if;
  if char_length(b) > 2000 then raise exception 'That message is too long (2000 letters max)'; end if;
  if not jom_are_friends(me, p_to) then raise exception 'You can only message your friends. Add them as a friend first.'; end if;
  if jom_blocked(me, p_to) then raise exception 'You cannot message this person.'; end if;
  if (select count(*) from messages where sender = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Slow down a little — try again in a minute.'; end if;
  insert into messages (sender, recipient, body, verse_ref) values (me, p_to, b, nullif(left(trim(coalesce(p_ref, '')), 80), ''))
    returning id into new_id;
  return new_id;
end $$;

-- 4) My conversations (newest first) with unread counts
create or replace function public.my_chats() returns table (
  other uuid, name text, avatar_url text, last_body text, last_ref text, last_at timestamptz, last_mine boolean,
  unread int, last_seen timestamptz, is_friend boolean, blocked_by_me boolean)
language sql stable security definer set search_path = public as $$
  with mine as (
    select m.*, case when m.sender = auth.uid() then m.recipient else m.sender end as o
    from messages m where (m.sender = auth.uid() or m.recipient = auth.uid()) and not (auth.uid() = any(m.hidden_for))
  ), last as (select distinct on (o) * from mine order by o, created_at desc)
  select l.o, coalesce(nullif(trim(p.name), ''), 'Member'), p.avatar_url, l.body, l.verse_ref, l.created_at, l.sender = auth.uid(),
    (select count(*)::int from mine x where x.o = l.o and x.recipient = auth.uid() and x.read_at is null),
    case when p.show_online then p.last_seen end,
    jom_are_friends(auth.uid(), l.o),
    exists (select 1 from user_blocks ub where ub.blocker = auth.uid() and ub.blocked = l.o)
  from last l left join profiles p on p.id = l.o
  where auth.uid() is not null
  order by l.created_at desc limit 200;
$$;

-- 5) One conversation (the newest 100, or older ones before p_before) — also marks them as read
create or replace function public.chat_with(p_other uuid, p_before timestamptz default null) returns table (
  id uuid, mine boolean, body text, verse_ref text, created_at timestamptz, read_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first'; end if;
  update messages m set read_at = now() where m.recipient = me and m.sender = p_other and m.read_at is null;
  return query select m.id, m.sender = me, m.body, m.verse_ref, m.created_at, m.read_at from (
      select * from messages m2
      where ((m2.sender = me and m2.recipient = p_other) or (m2.sender = p_other and m2.recipient = me))
        and not (me = any(m2.hidden_for)) and (p_before is null or m2.created_at < p_before)
      order by m2.created_at desc limit 100) m
    order by m.created_at;
end $$;

-- 6) Unread count for the badge
create or replace function public.unread_messages() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from messages where recipient = auth.uid() and read_at is null and not (auth.uid() = any(hidden_for));
$$;

-- 7) Clear a conversation from MY phone list (the other person keeps theirs)
create or replace function public.hide_chat(p_other uuid) returns void
language sql security definer set search_path = public as $$
  update messages set hidden_for = array_append(hidden_for, auth.uid()), read_at = coalesce(read_at, case when recipient = auth.uid() then now() end)
  where ((sender = auth.uid() and recipient = p_other) or (sender = p_other and recipient = auth.uid()))
    and not (auth.uid() = any(hidden_for));
$$;

-- 8) Block / unblock
create or replace function public.block_user(p_other uuid, p_block boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if p_block then insert into user_blocks (blocker, blocked) values (auth.uid(), p_other) on conflict do nothing;
  else delete from user_blocks where blocker = auth.uid() and blocked = p_other; end if;
end $$;

-- 9) Report a message (a copy of the words is kept for the admins even if it is later deleted)
create or replace function public.report_message(p_msg uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m messages;
begin
  select * into m from messages where id = p_msg and recipient = auth.uid();
  if m.id is null then raise exception 'Message not found'; end if;
  insert into message_reports (message, reporter, reported, body, reason) values (m.id, auth.uid(), m.sender, m.body, left(p_reason, 500));
end $$;

-- 10) For the admins: reported messages
create or replace function public.admin_message_reports() returns table (
  id uuid, created_at timestamptz, reporter_name text, reported uuid, reported_name text, body text, reason text, status text)
language sql stable security definer set search_path = public as $$
  select r.id, r.created_at, coalesce(a.name, 'Member'), r.reported, coalesce(b.name, 'Member'), r.body, r.reason, r.status
  from message_reports r left join profiles a on a.id = r.reporter left join profiles b on b.id = r.reported
  where public.is_app_admin() order by r.status = 'done', r.created_at desc limit 200;
$$;
create or replace function public.admin_report_done(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update message_reports set status = 'done' where id = p_id and public.is_app_admin();
$$;

-- 11) Link this phone's notifications to my account (for message notifications)
create or replace function public.claim_push(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  update push_subscriptions set user_id = auth.uid() where endpoint = p_endpoint and auth.uid() is not null;
$$;

revoke all on function public.send_message(uuid, text, text), public.my_chats(), public.chat_with(uuid, timestamptz), public.unread_messages(),
  public.hide_chat(uuid), public.block_user(uuid, boolean), public.report_message(uuid, text), public.admin_message_reports(),
  public.admin_report_done(uuid), public.claim_push(text) from public, anon;
grant execute on function public.send_message(uuid, text, text), public.my_chats(), public.chat_with(uuid, timestamptz), public.unread_messages(),
  public.hide_chat(uuid), public.block_user(uuid, boolean), public.report_message(uuid, text), public.admin_message_reports(),
  public.admin_report_done(uuid), public.claim_push(text) to authenticated;

-- 12) A member's profile page: photo, bio, church, friends count, mutual friends, last online.
--     Visible only to the person, their friends and the app admins. Prayer focus only for friends.
create or replace function public.member_profile(p_id uuid) returns json
language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'id', p.id, 'name', coalesce(nullif(trim(p.name), ''), 'Member'), 'avatar_url', p.avatar_url,
    'church', p.church, 'country', p.country, 'bio', p.bio, 'joined', u.created_at,
    'last_seen', case when p.show_online or p.id = auth.uid() then p.last_seen end,
    'hides_online', not p.show_online,
    'friends', (select count(*) from friendships f where f.status = 'accepted' and p.id in (f.requester, f.addressee)),
    'is_me', p.id = auth.uid(),
    'is_friend', jom_are_friends(auth.uid(), p.id),
    'blocked_by_me', exists (select 1 from user_blocks b where b.blocker = auth.uid() and b.blocked = p.id),
    'shares_notes', p.share_notes, 'suspended', p.suspended, 'admin', public.is_app_admin(),
    'prayer_focus', case when p.id = auth.uid() or jom_are_friends(auth.uid(), p.id) then p.prayer_focus end,
    'mutual', coalesce((select json_agg(json_build_object('id', q.id, 'name', coalesce(q.name, 'Friend'), 'avatar_url', q.avatar_url) order by q.name)
        from profiles q
        where q.id <> auth.uid() and q.id <> p.id and jom_are_friends(auth.uid(), q.id) and jom_are_friends(p.id, q.id)), '[]'::json))
  from profiles p join auth.users u on u.id = p.id
  where auth.uid() is not null and p.id = p_id
    and (p.id = auth.uid() or jom_are_friends(auth.uid(), p.id) or public.is_app_admin())
    and (not p.suspended or p.id = auth.uid() or public.is_app_admin())
    and not exists (select 1 from user_blocks b where b.blocker = p.id and b.blocked = auth.uid());
$$;
revoke all on function public.member_profile(uuid) from public, anon;
grant execute on function public.member_profile(uuid) to authenticated;

-- 13) New members: keep the country chosen at sign-up on their profile
create or replace function public.jom_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, country, is_public)
  values (new.id, nullif(trim(new.raw_user_meta_data ->> 'name'), ''), nullif(left(trim(new.raw_user_meta_data ->> 'country'), 60), ''), true)
  on conflict (id) do nothing;
  return new;
end $$;

-- ===================== SAFETY: delete account, terms, report profiles, admin hide =====================

-- 14) Delete my account completely (login, profile, library, messages, friends, prayers — everything linked to it)
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first'; end if;
  delete from public.push_subscriptions where user_id = me;
  delete from auth.users where id = me;
end $$;

-- 15) Accepting the terms of use
create or replace function public.accept_terms() returns void
language sql security definer set search_path = public as $$
  update profiles set terms_at = now() where id = auth.uid();
$$;

-- 16) Report a member's profile (photo, name or bio)
create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references auth.users(id) on delete cascade,
  reported uuid references auth.users(id) on delete cascade,
  reason text check (reason is null or char_length(reason) <= 500),
  snapshot jsonb,
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'done'))
);
alter table public.user_reports enable row level security;
revoke all on public.user_reports from anon, authenticated;
create or replace function public.report_user(p_user uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if p_user = auth.uid() then raise exception 'That is you'; end if;
  if (select count(*) from user_reports where reporter = auth.uid() and created_at > now() - interval '1 hour') >= 10 then raise exception 'Too many reports — please try later'; end if;
  insert into user_reports (reporter, reported, reason, snapshot)
    select auth.uid(), p.id, left(p_reason, 500), json_build_object('name', p.name, 'bio', p.bio, 'avatar_url', p.avatar_url, 'church', p.church)::jsonb
    from profiles p where p.id = p_user;
end $$;

-- 17) Admins: reported profiles, hide/unhide a member, remove their photo & bio
create or replace function public.admin_user_reports() returns table (
  id uuid, created_at timestamptz, reporter_name text, reported uuid, reported_name text, reason text, snapshot jsonb, status text, suspended boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.created_at, coalesce(a.name, 'Member'), r.reported, coalesce(b.name, 'Member'), r.reason, r.snapshot, r.status, coalesce(b.suspended, false)
  from user_reports r left join profiles a on a.id = r.reporter left join profiles b on b.id = r.reported
  where public.is_app_admin() order by r.status = 'done', r.created_at desc limit 200;
$$;
create or replace function public.admin_user_report_done(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update user_reports set status = 'done' where id = p_id and public.is_app_admin();
$$;
create or replace function public.admin_suspend_user(p_user uuid, p_on boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'Admins only'; end if;
  update profiles set suspended = p_on where id = p_user;
end $$;
create or replace function public.admin_clear_profile(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_admin() then raise exception 'Admins only'; end if;
  update profiles set avatar_url = null, bio = null where id = p_user;
end $$;

-- 18) The members list is for the app admins only (everyone else sees just the total). Hidden (suspended) members: not in the list, profile not visible, cannot send messages
create or replace function public.members_list(p_search text default '')
returns table (id uuid, name text, avatar_url text, church text, country text, joined timestamptz, friend_status text)
language sql stable security definer set search_path = public, auth as $$
  select p.id, coalesce(nullif(trim(p.name), ''), 'Member'), p.avatar_url, p.church, p.country, u.created_at,
    (select case when f.status = 'accepted' then 'friends' when f.requester = auth.uid() then 'sent' else 'received' end
       from friendships f where (f.requester = auth.uid() and f.addressee = p.id) or (f.requester = p.id and f.addressee = auth.uid()) limit 1)
  from profiles p join auth.users u on u.id = p.id
  where false -- the members list is private: nobody, not even the admin, can list who has joined
    and p.id <> auth.uid()
    and (coalesce(p_search, '') = '' or p.name ilike '%' || p_search || '%' or p.church ilike '%' || p_search || '%')
  order by u.created_at desc limit 300;
$$;


create or replace function public.jom_not_suspended() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles where id = new.sender and suspended) then
    raise exception 'Your account has been paused by the app team, so you cannot send messages.'; end if;
  return new;
end $$;
drop trigger if exists jom_messages_not_suspended on public.messages;
create trigger jom_messages_not_suspended before insert on public.messages for each row execute function public.jom_not_suspended();

revoke all on function public.delete_my_account(), public.accept_terms(), public.report_user(uuid, text), public.admin_user_reports(),
  public.admin_user_report_done(uuid), public.admin_suspend_user(uuid, boolean), public.admin_clear_profile(uuid), public.members_list(text) from public, anon;
grant execute on function public.delete_my_account(), public.accept_terms(), public.report_user(uuid, text), public.admin_user_reports(),
  public.admin_user_report_done(uuid), public.admin_suspend_user(uuid, boolean), public.admin_clear_profile(uuid), public.members_list(text) to authenticated;

-- 19) Invite links (…/join/?i=CODE): show the inviter's first name on the welcome screen, even before sign-up
create or replace function public.invite_name(p_code text) returns text
language sql stable security definer set search_path = public as $$
  select split_part(coalesce(nullif(trim(name), ''), 'A friend'), ' ', 1) from profiles
  where friend_code = upper(trim(p_code)) and not suspended limit 1;
$$;
revoke all on function public.invite_name(text) from public;
grant execute on function public.invite_name(text) to anon, authenticated;

-- 20) Adding a friend by id (from the members list) is for admins only; everyone else connects with invite links or friend codes
create or replace function public.add_friend_id(p_other uuid) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); other_name text;
begin
  if me is null then raise exception 'Please sign in first'; end if;
  if not public.is_app_admin() then raise exception 'Use an invite link or friend code to add friends.'; end if;
  if p_other = me then raise exception 'That is you'; end if;
  select coalesce(name, 'Your friend') into other_name from profiles where id = p_other;
  if other_name is null then raise exception 'That member is not available'; end if;
  if exists (select 1 from friendships where requester = p_other and addressee = me) then
    update friendships set status = 'accepted' where requester = p_other and addressee = me;
  else
    insert into friendships (requester, addressee, status) values (me, p_other, 'accepted') on conflict (requester, addressee) do update set status = 'accepted';
  end if;
  return other_name;
end $$;
revoke all on function public.add_friend_id(uuid) from public, anon;
grant execute on function public.add_friend_id(uuid) to authenticated;

-- 21) Who is an admin (so the app can show an "Admin" badge next to their name). Returns only the admins' ids.
create or replace function public.app_admin_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(user_id), '{}') from app_admins;
$$;
revoke all on function public.app_admin_ids() from public;
grant execute on function public.app_admin_ids() to anon, authenticated;

-- 22) Help & prayer conversations: replies come from "One More Lord Ministry Team", never from an admin's own name
create table if not exists public.help_messages (
  id uuid primary key default gen_random_uuid(),
  request uuid not null references public.help_requests(id) on delete cascade,
  from_team boolean not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed boolean not null default false
);
create index if not exists help_messages_req on public.help_messages (request, created_at);
alter table public.help_messages enable row level security;
revoke all on public.help_messages from anon, authenticated;

-- the team replies (admins only)
create or replace function public.help_team_reply(p_request uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare nid uuid; b text := trim(coalesce(p_body, ''));
begin
  if not public.is_app_admin() then raise exception 'Admins only'; end if;
  if b = '' then raise exception 'Write a reply first'; end if;
  insert into help_messages (request, from_team, body) values (p_request, true, left(b, 2000)) returning id into nid;
  update help_requests set status = 'contacted' where id = p_request and status = 'new';
  return nid;
end $$;
-- the conversation, for the admins
create or replace function public.admin_help_thread(p_request uuid) returns table (id uuid, from_team boolean, body text, created_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, m.from_team, m.body, m.created_at, m.read_at from help_messages m where m.request = p_request and public.is_app_admin() order by m.created_at;
$$;
-- the person who asked: their requests and the team's replies (marks replies as read)
create or replace function public.my_help_threads() returns json
language plpgsql security definer set search_path = public as $$
declare out json;
begin
  if auth.uid() is null then return '[]'::json; end if;
  select coalesce(json_agg(json_build_object('id', r.id, 'created_at', r.created_at, 'message', r.message, 'topics', r.topics,
      'replies', coalesce((select json_agg(json_build_object('id', m.id, 'from_team', m.from_team, 'body', m.body, 'created_at', m.created_at) order by m.created_at) from help_messages m where m.request = r.id), '[]'::json))
    order by r.created_at), '[]'::json) into out
  from help_requests r where r.user_id = auth.uid();
  update help_messages m set read_at = now() from help_requests r where m.request = r.id and r.user_id = auth.uid() and m.from_team and m.read_at is null;
  return out;
end $$;
create or replace function public.my_help_unread() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from help_messages m join help_requests r on r.id = m.request where r.user_id = auth.uid() and m.from_team and m.read_at is null;
$$;
-- the person writes back (goes to the admins' Help messages, marked new again)
create or replace function public.help_user_reply(p_request uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare nid uuid; b text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if not exists (select 1 from help_requests where id = p_request and user_id = auth.uid()) then raise exception 'Conversation not found'; end if;
  if b = '' then raise exception 'Write a message first'; end if;
  if (select count(*) from help_messages m join help_requests r on r.id = m.request where r.user_id = auth.uid() and not m.from_team and m.created_at > now() - interval '1 minute') >= 10 then raise exception 'Slow down a little — try again in a minute.'; end if;
  insert into help_messages (request, from_team, body) values (p_request, false, left(b, 2000)) returning id into nid;
  update help_requests set status = 'new' where id = p_request;
  return nid;
end $$;
revoke all on function public.help_team_reply(uuid, text), public.admin_help_thread(uuid), public.my_help_threads(), public.my_help_unread(), public.help_user_reply(uuid, text) from public, anon;
grant execute on function public.help_team_reply(uuid, text), public.admin_help_thread(uuid), public.my_help_threads(), public.my_help_unread(), public.help_user_reply(uuid, text) to authenticated;

-- Check: these are ALL the admins. Only your own email should be listed. To remove someone: delete from public.app_admins where user_id = (select id from auth.users where email = 'their@email');
select u.email as admin_email from public.app_admins a join auth.users u on u.id = a.user_id;
