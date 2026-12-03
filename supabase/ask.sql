-- Just One More Lord — Bible study helper (run once in Supabase → SQL Editor).
-- ai_usage: how many questions each member asked each day (for the fair-use daily limit). Only the edge function writes it.
create table if not exists public.ai_usage (user_id uuid references auth.users on delete cascade, day date, n int not null default 0, primary key (user_id, day));
alter table public.ai_usage enable row level security; -- no policies: members cannot read or change it, only the service role
-- ai_reports: "This answer is wrong" reports from members, for the ministry team to review.
create table if not exists public.ai_reports (id bigserial primary key, user_id uuid references auth.users on delete cascade default auth.uid(), question text, answer jsonb, reason text, created_at timestamptz default now());
alter table public.ai_reports enable row level security;
drop policy if exists "members report answers" on public.ai_reports;
create policy "members report answers" on public.ai_reports for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "admins read reports" on public.ai_reports;
create policy "admins read reports" on public.ai_reports for select to authenticated using (exists (select 1 from public.app_admins a where a.user_id = auth.uid()));
