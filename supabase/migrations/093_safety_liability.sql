-- Safety and liability records (2026-12-01).
--
-- Plan: the Findamine safety and liability plan (kept outside this public
-- repo), decisions D1 to D21 (approved by Mark 2026-12-01). Sections 1 to 7 are additive: new tables and new columns, no
-- existing row is rewritten. Section 8 replaces two leaderboard functions.
--
--   1. legal_acceptances        who agreed to which document version, when and
--                               how (sign-up clickwrap D2, re-acceptance D3,
--                               creator agreement, child supervision D16).
--   2. safety_acknowledgements  the per-hunt safety briefing tap (D4, D11,
--                               D14), one row per tap, tied to the session.
--   3. hunt_safety_checks       the creator's publish checklist (D12) and the
--                               reviewer's checklist, item by item.
--   4. locations.hazard_flags   stop hazard flags (near traffic, water...).
--                               Changing them sends an approved hunt back to
--                               review, like changing safety_notes does.
--   5. stop_safety_holds        a stop hidden from players until a reviewer
--                               looks: two "unsafe place" reports (D13), a
--                               property owner's request (D19), or an admin.
--   6. removal_requests         property-owner removal requests from the
--                               public /removal-request form (D19).
--   7. account_age_signals      app-store age and parental-consent signals
--                               (D21, Utah Code 13-76, from 2027-05-06).
--   8. leaderboard tiebreak     overall_leaderboard and get_session_leaderboard
--                               no longer rank by who finished first (D9).
--
-- Records are insert-only. Only the API (service role) writes them; a signed-in
-- user can read their own rows, admins can read all, and nobody can update or
-- delete them through PostgREST. No IP address, device id or location is
-- stored with any of them.
--
-- Account deletion (D17, "keep today's behavior"): delete_user_account (071)
-- keeps the users row as a "Deleted user" placeholder and deletes play
-- sessions. safety_acknowledgements cascade with the play session, as play
-- history does today. legal_acceptances stay attached to the placeholder,
-- which leaves the reduced record the consent records already keep (that an
-- agreement was given, which version, and when, but not who).
--
-- Apply BEFORE deploying the code that reads these tables.
-- Safe to run more than once.

-- ── 1. legal_acceptances ───────────────────────────────────────

create table if not exists public.legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  document text not null,
  version text not null,
  method text not null,
  -- Parent, teacher and creator sign-ups also confirm they are 18 or older (D2).
  age_confirmed_adult boolean not null default false,
  -- For a child-supervision agreement: the child account it covers.
  subject_user_id uuid references public.users(id) on delete set null,
  accepted_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint legal_acceptances_document_check
    check (document in ('terms', 'privacy', 'creator_agreement', 'child_supervision')),
  constraint legal_acceptances_method_check
    check (method in ('signup', 'reaccept', 'creator_first_hunt', 'register_child', 'admin_import')),
  constraint legal_acceptances_version_length check (char_length(version) between 1 and 40),
  constraint legal_acceptances_metadata_size check (pg_column_size(metadata) <= 4000)
);

create index if not exists idx_legal_acceptances_user_doc
  on public.legal_acceptances (user_id, document, accepted_at desc);

alter table public.legal_acceptances enable row level security;

drop policy if exists "legal_acceptances_select_own_or_admin" on public.legal_acceptances;
create policy "legal_acceptances_select_own_or_admin" on public.legal_acceptances
  for select using (user_id = private.user_id() or private.user_role() = 'admin');

revoke insert, update, delete, truncate on public.legal_acceptances from anon, authenticated;

comment on table public.legal_acceptances is
  'Insert-only record of each agreement to a legal document version. Written only by the API (service role).';

-- ── 2. safety_acknowledgements ─────────────────────────────────

create table if not exists public.safety_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  hunt_id uuid not null references public.hunts(id) on delete cascade,
  play_session_id uuid references public.play_sessions(id) on delete cascade,
  notice_version integer not null,
  terms_version text not null,
  -- adult | teen | child. A child's tap is a reminder, not an agreement (D11).
  variant text not null,
  -- new_session | resume (D14: a resume more than 12 hours after the last tap)
  context text not null,
  -- The hunt-specific lines that were shown (stop count, notes, dark, daylight only).
  shown jsonb not null default '{}'::jsonb,
  acknowledged_at timestamptz not null default now(),
  constraint safety_ack_variant_check check (variant in ('adult', 'teen', 'child')),
  constraint safety_ack_context_check check (context in ('new_session', 'resume')),
  constraint safety_ack_shown_size check (pg_column_size(shown) <= 4000)
);

create index if not exists idx_safety_ack_session
  on public.safety_acknowledgements (play_session_id, acknowledged_at desc);
create index if not exists idx_safety_ack_user_hunt
  on public.safety_acknowledgements (user_id, hunt_id, acknowledged_at desc);

alter table public.safety_acknowledgements enable row level security;

drop policy if exists "safety_ack_select_own_or_admin" on public.safety_acknowledgements;
create policy "safety_ack_select_own_or_admin" on public.safety_acknowledgements
  for select using (user_id = private.user_id() or private.user_role() = 'admin');

revoke insert, update, delete, truncate on public.safety_acknowledgements from anon, authenticated;

comment on table public.safety_acknowledgements is
  'Insert-only record of each per-hunt safety briefing tap. Written only by the start route (service role).';

-- ── 3. hunt_safety_checks ──────────────────────────────────────

create table if not exists public.hunt_safety_checks (
  id uuid primary key default gen_random_uuid(),
  hunt_id uuid not null references public.hunts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  -- publish: the creator's checklist. review: the reviewer's checklist.
  kind text not null,
  checklist_version integer not null,
  items text[] not null,
  -- review only: the outcome the checklist went with.
  outcome text,
  checked_at timestamptz not null default now(),
  constraint hunt_safety_checks_kind_check check (kind in ('publish', 'review')),
  constraint hunt_safety_checks_outcome_check check (outcome is null or outcome in ('approved', 'rejected')),
  constraint hunt_safety_checks_items_count check (cardinality(items) <= 30)
);

create index if not exists idx_hunt_safety_checks_hunt
  on public.hunt_safety_checks (hunt_id, kind, checked_at desc);

alter table public.hunt_safety_checks enable row level security;

drop policy if exists "hunt_safety_checks_select" on public.hunt_safety_checks;
create policy "hunt_safety_checks_select" on public.hunt_safety_checks
  for select using (
    user_id = private.user_id()
    or private.user_role() in ('admin', 'researcher')
    or exists (
      select 1 from public.hunts h
      where h.id = hunt_safety_checks.hunt_id and h.created_by = private.user_id()
    )
  );

revoke insert, update, delete, truncate on public.hunt_safety_checks from anon, authenticated;

-- ── 4. locations.hazard_flags ──────────────────────────────────

alter table public.locations
  add column if not exists hazard_flags text[] not null default '{}'::text[];

alter table public.locations
  drop constraint if exists locations_hazard_flags_check;
alter table public.locations
  add constraint locations_hazard_flags_check
  check (hazard_flags <@ array[
    'near_traffic', 'near_water', 'steep_or_uneven', 'unlit_at_night',
    'limited_hours', 'permission_obtained'
  ]::text[]);

comment on column public.locations.hazard_flags is
  'Creator-set stop hazard flags (src/lib/safety/hazards.ts). Any of the first five needs a safety note.';

-- Same function as 073, with hazard_flags added to what counts as a change
-- players would see, so lowering a flag sends an approved hunt back to review.
create or replace function private.requeue_hunts_using_content()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hunt uuid;
  v_changed boolean;
begin
  if private.caller_is_reviewer() then
    return new;
  end if;

  if tg_table_name = 'tasks' then
    v_changed := new.title is distinct from old.title
      or new.description is distinct from old.description
      or new.content is distinct from old.content
      or new.feedback is distinct from old.feedback
      or new.challenge_type is distinct from old.challenge_type;
  elsif tg_table_name = 'primers' then
    v_changed := new.title is distinct from old.title
      or new.content is distinct from old.content;
  else -- locations
    v_changed := new.name is distinct from old.name
      or new.description is distinct from old.description
      or new.address is distinct from old.address
      or new.safety_notes is distinct from old.safety_notes
      or new.hazard_flags is distinct from old.hazard_flags
      or new.latitude is distinct from old.latitude
      or new.longitude is distinct from old.longitude
      or new.radius_meters is distinct from old.radius_meters;
  end if;
  if not v_changed then
    return new;
  end if;

  for v_hunt in
    select distinct f.hunt_id
    from public.finds f
    where f.deleted_at is null
      and case tg_table_name
            when 'tasks' then f.task_id = new.id
            when 'primers' then f.primer_id = new.id
            else f.location_id = new.id
          end
  loop
    perform private.requeue_hunt_for_review(v_hunt);
  end loop;
  return new;
end;
$$;

revoke all on function private.requeue_hunts_using_content() from public;
grant execute on function private.requeue_hunts_using_content() to anon, authenticated, service_role;

-- ── 5. stop_safety_holds ───────────────────────────────────────

create table if not exists public.stop_safety_holds (
  id uuid primary key default gen_random_uuid(),
  find_id uuid not null references public.finds(id) on delete cascade,
  hunt_id uuid not null references public.hunts(id) on delete cascade,
  reason text not null,
  -- Distinct players' unsafe reports counted when the hold was placed.
  report_count integer not null default 0,
  removal_request_id uuid,
  held_at timestamptz not null default now(),
  held_by uuid references public.users(id) on delete set null,
  released_at timestamptz,
  released_by uuid references public.users(id) on delete set null,
  release_note text,
  constraint stop_safety_holds_reason_check
    check (reason in ('unsafe_reports', 'removal_request', 'admin')),
  constraint stop_safety_holds_note_length
    check (release_note is null or char_length(release_note) <= 1000)
);

-- At most one open hold per stop.
create unique index if not exists uq_stop_safety_holds_open
  on public.stop_safety_holds (find_id) where released_at is null;
create index if not exists idx_stop_safety_holds_hunt
  on public.stop_safety_holds (hunt_id) where released_at is null;

alter table public.stop_safety_holds enable row level security;

drop policy if exists "stop_safety_holds_select" on public.stop_safety_holds;
create policy "stop_safety_holds_select" on public.stop_safety_holds
  for select using (
    private.user_role() in ('admin', 'researcher')
    or exists (
      select 1 from public.hunts h
      where h.id = stop_safety_holds.hunt_id and h.created_by = private.user_id()
    )
  );

revoke insert, update, delete, truncate on public.stop_safety_holds from anon, authenticated;

-- ── 6. removal_requests ────────────────────────────────────────

create table if not exists public.removal_requests (
  id uuid primary key default gen_random_uuid(),
  -- What the requester pointed at: a hunt link, a stop, or just an address.
  hunt_id uuid references public.hunts(id) on delete set null,
  find_id uuid references public.finds(id) on delete set null,
  place_description text not null,
  requester_name text not null,
  requester_email text not null,
  relationship text not null,
  reason text not null,
  details text,
  status text not null default 'pending',
  -- D19: hide from new players within 2 business days of the request.
  respond_by timestamptz not null,
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  action_taken text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint removal_requests_relationship_check
    check (relationship in ('owner', 'manager', 'resident', 'neighbor', 'public_agency', 'other')),
  constraint removal_requests_reason_check
    check (reason in ('private_property', 'near_home', 'unsafe', 'closed_or_restricted', 'disturbance', 'other')),
  constraint removal_requests_status_check
    check (status in ('pending', 'actioned', 'dismissed')),
  constraint removal_requests_lengths check (
    char_length(place_description) between 1 and 500
    and char_length(requester_name) between 1 and 200
    and char_length(requester_email) between 3 and 320
    and (details is null or char_length(details) <= 2000)
    and (action_taken is null or char_length(action_taken) <= 1000)
  )
);

create index if not exists idx_removal_requests_pending
  on public.removal_requests (respond_by) where status = 'pending';

drop trigger if exists set_removal_requests_updated_at on public.removal_requests;
create trigger set_removal_requests_updated_at
  before update on public.removal_requests
  for each row execute function public.set_updated_at();

alter table public.removal_requests enable row level security;

drop policy if exists "removal_requests_select_admin" on public.removal_requests;
create policy "removal_requests_select_admin" on public.removal_requests
  for select using (private.user_role() = 'admin');

revoke insert, update, delete, truncate on public.removal_requests from anon, authenticated;

alter table public.stop_safety_holds
  drop constraint if exists stop_safety_holds_removal_request_fk;
alter table public.stop_safety_holds
  add constraint stop_safety_holds_removal_request_fk
  foreign key (removal_request_id) references public.removal_requests(id) on delete set null;

-- ── 7. account_age_signals ─────────────────────────────────────

create table if not exists public.account_age_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  -- apple_declared_age_range | google_play_age_signals | admin
  source text not null,
  -- under_13 | 13_15 | 16_17 | adult | unknown
  age_category text not null,
  -- verified | not_verified | unknown
  parental_consent text not null,
  received_at timestamptz not null default now(),
  constraint account_age_signals_source_check
    check (source in ('apple_declared_age_range', 'google_play_age_signals', 'admin')),
  constraint account_age_signals_category_check
    check (age_category in ('under_13', '13_15', '16_17', 'adult', 'unknown')),
  constraint account_age_signals_consent_check
    check (parental_consent in ('verified', 'not_verified', 'unknown'))
);

create index if not exists idx_account_age_signals_user
  on public.account_age_signals (user_id, received_at desc);

alter table public.account_age_signals enable row level security;

drop policy if exists "account_age_signals_select_own_or_admin" on public.account_age_signals;
create policy "account_age_signals_select_own_or_admin" on public.account_age_signals
  for select using (user_id = private.user_id() or private.user_role() = 'admin');

revoke insert, update, delete, truncate on public.account_age_signals from anon, authenticated;

-- ── 8. Leaderboard tiebreak without finish time (D9) ───────────
-- Ranking who finished first rewards rushing between stops. Both functions
-- are their migration 085 definitions with the finish-time tiebreak removed:
-- equal totals are ordered by total solve time (timed only from "I'm ready"
-- at each stop, so travel is never timed), then by a fixed id so the order is
-- stable. create or replace keeps each function's grants.

create or replace function public.overall_leaderboard(p_limit int default 25)
returns table (
  user_id uuid,
  total_score bigint,
  hunts_completed bigint,
  display_name text,
  avatar_url text,
  role text,
  best_codename text
)
language sql
stable
set search_path = public
as $$
  select
    ps.user_id,
    round(sum(public.comparable_score(coalesce(ps.total_score, 0), h.metadata)))::bigint as total_score,
    count(*)::bigint as hunts_completed,
    u.display_name,
    u.avatar_url,
    u.role,
    -- Pick the most recently used codename for display
    (select ps2.codename
     from public.play_sessions ps2
     where ps2.user_id = ps.user_id
       and ps2.codename is not null
       and ps2.status = 'completed'
     order by ps2.completed_at desc nulls last
     limit 1
    ) as best_codename
  from public.play_sessions ps
  join public.users u on u.id = ps.user_id
  left join public.hunts h on h.id = ps.hunt_id
  where ps.status = 'completed'
    and u.deleted_at is null
  group by ps.user_id, u.display_name, u.avatar_url, u.role
  order by
    total_score desc,
    case when count(ps.total_solve_ms) = count(*) then sum(ps.total_solve_ms) end asc nulls last,
    ps.user_id
  limit p_limit;
$$;

create or replace function public.get_session_leaderboard(
  p_since timestamptz default null,
  p_subject text default null,
  p_limit int default 25
)
returns table(
  user_id uuid,
  total_score int,
  display_name text
) language sql stable set search_path = public as $$
  select
    ps.user_id,
    round(public.comparable_score(coalesce(ps.total_score, 0), h.metadata))::int as total_score,
    u.display_name
  from public.play_sessions ps
  left join public.users u on u.id = ps.user_id
  left join public.hunts h on h.id = ps.hunt_id
  where ps.status = 'completed'
    and (p_since is null or ps.completed_at >= p_since)
    and (p_subject is null or h.subject_domains @> array[p_subject])
  order by total_score desc, ps.total_solve_ms asc nulls last, ps.id
  limit greatest(1, least(coalesce(p_limit, 25), 100));
$$;

revoke all on function public.get_session_leaderboard(timestamptz, text, int) from public, anon, authenticated;
grant execute on function public.get_session_leaderboard(timestamptz, text, int) to service_role;
