-- Walking a hunt before it goes out (task B5).
--
--   hunts.needs_walk   true on hunts made in the app's new builder. Publishing
--                      one is refused until every stop has been walked. False
--                      on every hunt that exists now and on hunts a developer
--                      imports from a file.
--   hunt_stop_walks    one row per stop: who stood there, when, and how it was
--                      confirmed, plus the builder's notes about what is there.
--                      Keeps the pin that was checked, so a pin moved later
--                      needs walking again. It never stores where the person was.
--
-- Only the service role reads or writes the table: the rules live in the API
-- (src/app/api/v1/hunts/[id]/walk). Notes can hold answers, so they must never
-- reach a player.
--
-- APPLY THIS BEFORE DEPLOYING THE CODE THAT NEEDS IT. Without it the new
-- builder can't start a hunt, and once FINDAMINE_HUNT_WORKSPACE_ENABLED is 1
-- nobody can create one. Everything else keeps working.
--
-- Safe to run more than once. Rollback at the end of the file.

alter table public.hunts
  add column if not exists needs_walk boolean not null default false;

comment on column public.hunts.needs_walk is
  'Made in the in-app builder: every stop must be walked (hunt_stop_walks) before it can be published. Set by the API only.';

create table if not exists public.hunt_stop_walks (
  find_id uuid primary key references public.finds(id) on delete cascade,
  hunt_id uuid not null references public.hunts(id) on delete cascade,
  notes text,
  walked_at timestamptz,
  walked_by uuid references public.users(id) on delete set null,
  -- 'gps': the phone's position matched the pin. 'self': the builder said so,
  -- because GPS could not tell. Reviewers see which.
  method text,
  pin_latitude double precision,
  pin_longitude double precision,
  created_at timestamptz not null default now(),
  constraint hunt_stop_walks_notes check (notes is null or char_length(notes) between 1 and 1000),
  constraint hunt_stop_walks_method check (method is null or method in ('gps', 'self')),
  constraint hunt_stop_walks_complete check (
    (walked_at is null and method is null and pin_latitude is null and pin_longitude is null)
    or (walked_at is not null and method is not null and pin_latitude is not null and pin_longitude is not null)
  )
);

create index if not exists idx_hunt_stop_walks_hunt on public.hunt_stop_walks (hunt_id);
create index if not exists idx_hunt_stop_walks_walked_by
  on public.hunt_stop_walks (walked_by) where walked_by is not null;

alter table public.hunt_stop_walks enable row level security;
revoke all on public.hunt_stop_walks from public, anon, authenticated;
grant select, insert, update, delete on public.hunt_stop_walks to service_role;

comment on table public.hunt_stop_walks is
  'Which stops a builder has stood at, and their notes. Read and written only by the API (service role).';

-- Rollback (deploy code that does not use these first; it also drops the
-- record of who walked what):
--   drop table if exists public.hunt_stop_walks;
--   alter table public.hunts drop column if exists needs_walk;
