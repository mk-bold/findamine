-- Discovery journal storage (drafted 2026-12-08; NOT applied anywhere).
--
-- A private place for a player to write what they noticed. Design and privacy
-- contract: docs/DISCOVERY_JOURNAL_DESIGN.md. The app keeps the feature off
-- (FINDAMINE_JOURNAL_ENABLED) until this migration is applied, deletion and
-- export are verified, and the notice is reviewed.
--
-- Access: only the API (service role) reads or writes rows, and every API
-- query is filtered by the caller's users.id. anon and authenticated get no
-- table privileges at all, so a signed-in client cannot reach another
-- person's entries through PostgREST even if a policy is added by mistake.
-- RLS is enabled with no policies as a second lock.
--
-- Account deletion: delete_user_account (071) keeps the users row as a
-- "Deleted user" placeholder and sets users.deleted_at, so ON DELETE CASCADE
-- alone would leave entries behind. The trigger below deletes a person's
-- entries in the same transaction that sets deleted_at (children deleted with
-- a parent go through the same scrub). A second trigger refuses to write an
-- entry for a deleted or missing account, and takes a share lock on the users
-- row so a save already in flight cannot slip in after the scrub:
--   save first  -> the scrub waits for the lock, then deletes the new entry;
--   scrub first -> the save waits, re-reads the row, sees deleted_at and fails.
--
-- Additive only. Safe to run more than once. Rollback at the end of the file.

create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  body text not null,
  -- Which fixed reflection prompt the player chose (index into
  -- JOURNAL_PROMPTS), never prompt text and never AI output.
  prompt_key smallint,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint journal_entries_body_length check (char_length(body) between 1 and 4000),
  constraint journal_entries_body_not_blank check (btrim(body, E' \t\r\n') <> ''),
  constraint journal_entries_prompt_key check (prompt_key is null or prompt_key between 0 and 2),
  constraint journal_entries_version check (version >= 1)
);

create index if not exists idx_journal_entries_user_updated
  on public.journal_entries (user_id, updated_at desc);

drop trigger if exists set_journal_entries_updated_at on public.journal_entries;
create trigger set_journal_entries_updated_at
  before update on public.journal_entries
  for each row execute function public.set_updated_at();

alter table public.journal_entries enable row level security;
revoke all on public.journal_entries from anon, authenticated;

-- Refuse writes for a deleted or missing account (see header).
create or replace function private.journal_entry_owner_active()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.users
    where id = new.user_id and deleted_at is null
    for share;
  if not found then
    raise exception 'journal owner is not an active account'
      using errcode = 'P0001', hint = 'journal_owner_inactive';
  end if;
  return new;
end;
$$;

drop trigger if exists journal_entries_owner_active on public.journal_entries;
create trigger journal_entries_owner_active
  before insert or update of user_id, body on public.journal_entries
  for each row execute function private.journal_entry_owner_active();

-- Remove a person's entries when their account is scrubbed.
create or replace function private.journal_entries_on_account_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.journal_entries where user_id = new.id;
  return new;
end;
$$;

drop trigger if exists users_delete_journal_on_scrub on public.users;
create trigger users_delete_journal_on_scrub
  after update of deleted_at on public.users
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.journal_entries_on_account_deleted();

revoke all on function private.journal_entry_owner_active() from public, anon, authenticated;
revoke all on function private.journal_entries_on_account_deleted() from public, anon, authenticated;

comment on table public.journal_entries is
  'Discovery journal entries. Private to the owner; written and read only by the API (service role). Deleted with the account scrub.';

-- Rollback (run by hand only after exporting anything that must be kept):
--   drop trigger if exists users_delete_journal_on_scrub on public.users;
--   drop function if exists private.journal_entries_on_account_deleted();
--   drop table if exists public.journal_entries;
--   drop function if exists private.journal_entry_owner_active();
