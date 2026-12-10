-- Applied to production via the client_error_review_and_retention migration.
-- Existing client-error insertion and admin reading policies are unchanged.
create table if not exists public.client_error_reviews (
  log_id bigint primary key references public.client_error_logs(id) on delete cascade,
  reviewed_at timestamptz not null default now(),
  reviewed_by uuid not null default auth.uid()
);
alter table public.client_error_reviews enable row level security;
revoke all on public.client_error_reviews from public, anon, authenticated;
grant select on public.client_error_reviews to authenticated;
grant insert(log_id) on public.client_error_reviews to authenticated;
drop policy if exists client_error_reviews_admin_read on public.client_error_reviews;
create policy client_error_reviews_admin_read on public.client_error_reviews for select to authenticated using ((select auth.uid()) is not null and (select public.is_admin()));
drop policy if exists client_error_reviews_admin_insert on public.client_error_reviews;
create policy client_error_reviews_admin_insert on public.client_error_reviews for insert to authenticated with check (reviewed_by=(select auth.uid()) and (select public.is_admin()));
-- pg_cron already enabled. Hard cap applies to all client error logs, including
-- unresolved logs; issue/player reports and match data are not affected.
select cron.schedule('dartarena-client-error-retention','41 3 * * *',$job$delete from public.client_error_logs where created_at < now()-interval '30 days';$job$);
