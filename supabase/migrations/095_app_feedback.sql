-- General app feedback (2026-12-03).
--
-- One table for everything people tell us about the app itself:
--   broken | idea | question | other   from the /feedback form (anyone, signed
--                                      in or not)
--   hunt_rating                        the thumbs up or down (and an optional
--                                      comment) after a player finishes a hunt
--
-- Not teacher-to-student feedback (/api/v1/feedback) and not content or
-- unsafe-stop reports (moderation_reports, stop reports): those are unchanged.
--
-- Only the API (service role) writes rows. Admins read them through RLS; no
-- other role can read, update or delete them through PostgREST. Admins change
-- status through the admin API, which uses the service role.
--
-- context holds non-personal facts only: page path (no query string), browser
-- or app, app version, user agent, deployed commit and the sender's role. No
-- IP address and no location are stored.
--
-- user_id is set when a signed-in person sends feedback. contact_ok is true
-- only when they ticked "You can contact me", which the form never shows to
-- a child or an under-13 account, and the API forces false for them too.
--
-- Account deletion: delete_user_account (071) keeps the users row as a
-- "Deleted user" placeholder, so rows stay attached to it; a hard delete sets
-- user_id to null.
--
-- Additive only. Safe to run more than once. The code fails gracefully (a
-- clear "not ready yet" message) until this is applied.

create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  message text,
  rating smallint,
  hunt_id uuid references public.hunts(id) on delete set null,
  user_id uuid references public.users(id) on delete set null,
  contact_ok boolean not null default false,
  context jsonb not null default '{}'::jsonb,
  status text not null default 'new',
  admin_note text,
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_feedback_kind_check
    check (kind in ('broken', 'idea', 'question', 'other', 'hunt_rating')),
  constraint app_feedback_status_check
    check (status in ('new', 'seen', 'fixed')),
  constraint app_feedback_rating_check
    check (rating is null or rating in (-1, 1)),
  -- A hunt rating has a rating; every other kind has a message and no rating.
  constraint app_feedback_shape_check check (
    (kind = 'hunt_rating' and rating is not null)
    or (kind <> 'hunt_rating' and rating is null and message is not null)
  ),
  constraint app_feedback_lengths check (
    (message is null or char_length(message) between 1 and 2000)
    and (admin_note is null or char_length(admin_note) <= 1000)
  ),
  constraint app_feedback_context_size check (pg_column_size(context) <= 4000)
);

create index if not exists idx_app_feedback_status_created
  on public.app_feedback (status, created_at desc);
create index if not exists idx_app_feedback_kind_created
  on public.app_feedback (kind, created_at desc);
create index if not exists idx_app_feedback_hunt
  on public.app_feedback (hunt_id) where hunt_id is not null;

drop trigger if exists set_app_feedback_updated_at on public.app_feedback;
create trigger set_app_feedback_updated_at
  before update on public.app_feedback
  for each row execute function public.set_updated_at();

alter table public.app_feedback enable row level security;

drop policy if exists "app_feedback_select_admin" on public.app_feedback;
create policy "app_feedback_select_admin" on public.app_feedback
  for select using (private.user_role() = 'admin');

revoke insert, update, delete, truncate on public.app_feedback from anon, authenticated;

comment on table public.app_feedback is
  'App feedback (broken / idea / question / other) and end-of-hunt ratings. Written only by the API (service role); admins read.';
