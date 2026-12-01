-- Disk IO round 2 (PR #79). Safe to re-run. Same results for every query;
-- only how much work Postgres does to get them changes.

-- A. RLS: evaluate is_admin() ONCE per query instead of once per row.
--    Wrapping it in (select ...) lets Postgres cache it as an initPlan.
alter policy "fines_authenticated_select" on public.fines
  to authenticated using ((select public.is_admin()));
alter policy "members_authenticated_select" on public.members
  to authenticated using ((select public.is_admin()));
alter policy "audit_logs_authenticated_select" on public.audit_logs
  to authenticated using ((select public.is_admin()));
alter policy "social_probation_authenticated_select" on public.social_probation
  to authenticated using ((select public.is_admin()));
alter policy "authenticated_read_jp_sessions" on public.jp_sessions
  to authenticated using ((select public.is_admin()));
alter policy "authenticated_read_jp_session_fines" on public.jp_session_fines
  to authenticated using ((select public.is_admin()));
alter policy "authenticated_read_jp_session_changes" on public.jp_session_changes
  to authenticated using ((select public.is_admin()));

alter policy "root_can_read_system_events" on public.system_events
  using ((select exists (
    select 1 from public.admin_roles where user_id = (select auth.uid()) and role = 'root'
  )));
alter policy "root_can_insert_system_events" on public.system_events
  with check ((select exists (
    select 1 from public.admin_roles where user_id = (select auth.uid()) and role = 'root'
  )));

-- B. Missing indexes, so lookups stop reading whole tables.
-- Every is_admin() call and every admin API request looks up admin_roles by user.
create index if not exists admin_roles_user_idx on public.admin_roles(user_id);
-- Audit / system logs are always read newest-first, limit 200.
create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);
create index if not exists system_events_created_at_idx on public.system_events(created_at desc);
-- A member's fines (homepage lookup). schema.sql has it; make sure prod does too.
create index if not exists fines_member_id_idx on public.fines(member_id);
create index if not exists fines_term_idx on public.fines(term);
create index if not exists members_roll_idx on public.members(roll);
-- Foreign keys: without these, deleting a fine scans both session tables.
create index if not exists jp_session_fines_fine_idx on public.jp_session_fines(fine_id);
create index if not exists jp_session_changes_fine_idx on public.jp_session_changes(fine_id);
create index if not exists social_probation_member_idx on public.social_probation(member_id);
-- Nightly cron: open soc pro rows by reason.
create index if not exists social_probation_open_reason_idx
  on public.social_probation(reason) where end_date is null;

-- Refresh planner stats so the new indexes get used right away.
analyze public.fines, public.members, public.audit_logs, public.system_events,
  public.social_probation, public.jp_session_fines, public.jp_session_changes, public.admin_roles;
