-- Safety hardening batch 2 (2026-12-04):
--   1. app_feedback.is_safety         routes "This is about safety" submissions to /admin/moderation/safety
--   2. stop_safety_holds appeal cols  records a creator's "Ask for another look" request on a hidden stop
--   3. removal_requests.overdue_alerted_at  avoids repeating overdue alerts after 2 business days
--
-- Additive only. Safe to run more than once.

alter table public.app_feedback
  add column if not exists is_safety boolean not null default false;

create index if not exists idx_app_feedback_safety_open
  on public.app_feedback (created_at asc)
  where is_safety = true and status <> 'fixed';

alter table public.stop_safety_holds
  add column if not exists appeal_note text,
  add column if not exists appealed_at timestamptz,
  add column if not exists appealed_by uuid references public.users(id) on delete set null;

alter table public.stop_safety_holds
  drop constraint if exists stop_safety_holds_appeal_note_length;
alter table public.stop_safety_holds
  add constraint stop_safety_holds_appeal_note_length
  check (appeal_note is null or char_length(appeal_note) <= 500);

alter table public.removal_requests
  add column if not exists overdue_alerted_at timestamptz;
