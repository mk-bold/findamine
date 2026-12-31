-- Hunt building by invitation (task B1).
--
-- Building a hunt needs a grant on the account, separate from its role. The
-- API decides access in one place (src/lib/hunts/builder-access.ts): admins
-- and researchers always; adult, parent, teacher and hunt_creator accounts
-- with an active grant; nobody else. Granting and revoking never touch
-- users.role.
--
-- APPLY THIS BEFORE DEPLOYING THE CODE THAT NEEDS IT. Without these tables the
-- API refuses hunt building to everyone but admins and researchers.
--
--   hunt_builder_invites  one row per invite code. Only the SHA-256 of a code
--                         is stored; the code itself is shown once, when made.
--   hunt_builder_grants   one row per person who has, or had, access. A
--                         revoked row is kept: it is what stops a rerun of
--                         this file, or an old code, from restoring access.
--
-- People who can build when this first runs (teacher and hunt_creator
-- accounts that are not deleted) get a grant. That happens in the same
-- statement that creates the grants table, so running the file again never
-- grants anything: not to someone revoked since, and not to people who
-- signed up since.
--
-- Only the service role reads or writes these tables: anon and authenticated
-- have no privileges, and RLS is on with no policies as a second lock (as 100
-- does). It also removes the direct write privileges those two roles held on
-- hunts, finds, locations, tasks and primers. The app writes these tables
-- through the API on the service role, and the rule above lives in the API.
-- What a signed-in person can read directly does not change.
--
-- Account deletion (071) keeps the users row and sets deleted_at, so a
-- trigger deletes the grant at that point, and another refuses a grant for a
-- deleted account (same pattern and locking as 100).
--
-- Safe to run more than once. Rollback at the end of the file.

-- ── Invites ────────────────────────────────────────────────────
create table if not exists public.hunt_builder_invites (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  label text,
  max_uses integer not null default 1,
  use_count integer not null default 0,
  expires_at timestamptz not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.users(id) on delete set null,
  constraint hunt_builder_invites_code_hash check (code_hash ~ '^[0-9a-f]{64}$'),
  constraint hunt_builder_invites_label check (label is null or char_length(label) between 1 and 80),
  constraint hunt_builder_invites_max_uses check (max_uses between 1 and 500),
  constraint hunt_builder_invites_use_count check (use_count between 0 and max_uses)
);

alter table public.hunt_builder_invites enable row level security;
revoke all on public.hunt_builder_invites from public, anon, authenticated;
grant select, insert, update, delete on public.hunt_builder_invites to service_role;

create index if not exists idx_hunt_builder_invites_created
  on public.hunt_builder_invites (created_at desc);

-- ── Grants, and the one-time backfill ──────────────────────────
do $$
begin
  if to_regclass('public.hunt_builder_grants') is null then
    create table public.hunt_builder_grants (
      user_id uuid primary key references public.users(id) on delete cascade,
      -- Where the access came from. 'plan' is reserved for a paid plan;
      -- nothing writes it yet.
      source text not null,
      invite_id uuid references public.hunt_builder_invites(id) on delete set null,
      granted_by uuid references public.users(id) on delete set null,
      granted_at timestamptz not null default now(),
      revoked_at timestamptz,
      revoked_by uuid references public.users(id) on delete set null,
      constraint hunt_builder_grants_source
        check (source in ('existing_creator', 'invite', 'admin', 'plan'))
    );
    alter table public.hunt_builder_grants enable row level security;

    insert into public.hunt_builder_grants (user_id, source)
      select u.id, 'existing_creator'
        from public.users u
       where u.role in ('teacher', 'hunt_creator')
         and u.deleted_at is null;
  end if;
end;
$$;

alter table public.hunt_builder_grants enable row level security;
revoke all on public.hunt_builder_grants from public, anon, authenticated;
grant select, insert, update, delete on public.hunt_builder_grants to service_role;

create index if not exists idx_hunt_builder_grants_granted
  on public.hunt_builder_grants (granted_at desc);
create index if not exists idx_hunt_builder_grants_invite
  on public.hunt_builder_grants (invite_id) where invite_id is not null;

-- ── Account deletion ───────────────────────────────────────────
-- Refuse a grant for a deleted or missing account. The share lock means a
-- grant already in flight and a scrub cannot pass each other (see 100).
create or replace function private.hunt_builder_grant_owner_active()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.users
    where id = new.user_id and deleted_at is null
    for share;
  if not found then
    raise exception 'hunt builder grant owner is not an active account'
      using errcode = 'P0001', hint = 'hunt_builder_owner_inactive';
  end if;
  return new;
end;
$$;

drop trigger if exists hunt_builder_grants_owner_active on public.hunt_builder_grants;
create trigger hunt_builder_grants_owner_active
  before insert or update of user_id, revoked_at on public.hunt_builder_grants
  for each row execute function private.hunt_builder_grant_owner_active();

create or replace function private.hunt_builder_grant_on_account_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.hunt_builder_grants where user_id = new.id;
  return new;
end;
$$;

drop trigger if exists users_delete_hunt_builder_grant_on_scrub on public.users;
create trigger users_delete_hunt_builder_grant_on_scrub
  after update of deleted_at on public.users
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.hunt_builder_grant_on_account_deleted();

revoke all on function private.hunt_builder_grant_owner_active() from public, anon, authenticated;
revoke all on function private.hunt_builder_grant_on_account_deleted() from public, anon, authenticated;

-- ── Redeeming a code ───────────────────────────────────────────
-- Returns one of:
--   'granted'     the code was good and this person now has access
--   'already'     they already had access; the code was not used up
--   'ineligible'  their role can't hold access (teen, child), or the account
--                 is not active
--   'invalid'     unknown, expired, revoked or used-up code, or a person
--                 whose access was revoked (only an admin can restore it)
--
-- Atomic: the lock on the users row makes one person's requests take turns,
-- and the conditional UPDATE takes the invite's row lock and re-checks
-- use_count once it holds it, so two people can't share the last use. Any
-- error rolls back both the use and the grant.
create or replace function public.redeem_hunt_builder_invite(p_user_id uuid, p_code_hash text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_role text;
  v_revoked_at timestamptz;
  v_invite_id uuid;
begin
  select u.role into v_role
    from public.users u
   where u.id = p_user_id and u.deleted_at is null and u.status = 'active'
     for no key update;
  if not found then
    return 'ineligible';
  end if;
  if v_role in ('admin', 'researcher') then
    return 'already';
  end if;
  if v_role not in ('adult', 'parent', 'teacher', 'hunt_creator') then
    return 'ineligible';
  end if;

  select g.revoked_at into v_revoked_at
    from public.hunt_builder_grants g
   where g.user_id = p_user_id;
  if found then
    return case when v_revoked_at is null then 'already' else 'invalid' end;
  end if;

  update public.hunt_builder_invites i
     set use_count = i.use_count + 1
   where i.code_hash = p_code_hash
     and i.revoked_at is null
     and i.expires_at > now()
     and i.use_count < i.max_uses
  returning i.id into v_invite_id;
  if v_invite_id is null then
    return 'invalid';
  end if;

  insert into public.hunt_builder_grants (user_id, source, invite_id)
    values (p_user_id, 'invite', v_invite_id);
  return 'granted';
end;
$$;

revoke all on function public.redeem_hunt_builder_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_hunt_builder_invite(uuid, text) to service_role;

-- ── Hunt content is written through the API only ───────────────
revoke insert, update, delete, truncate
  on public.hunts, public.finds, public.locations, public.tasks, public.primers
  from anon, authenticated;

comment on table public.hunt_builder_grants is
  'Who may build hunts, besides admins and researchers. Active when revoked_at is null. Read and written only by the API (service role).';
comment on table public.hunt_builder_invites is
  'Invite codes for hunt building. Stores a hash, never the code. Read and written only by the API (service role).';

-- Rollback (deploy code that does not use these tables first; it also drops
-- the record of who was granted and revoked):
--   grant insert, update, delete, truncate
--     on public.hunts, public.finds, public.locations, public.tasks, public.primers
--     to anon, authenticated;
--   drop function if exists public.redeem_hunt_builder_invite(uuid, text);
--   drop trigger if exists users_delete_hunt_builder_grant_on_scrub on public.users;
--   drop function if exists private.hunt_builder_grant_on_account_deleted();
--   drop table if exists public.hunt_builder_grants;
--   drop function if exists private.hunt_builder_grant_owner_active();
--   drop table if exists public.hunt_builder_invites;
