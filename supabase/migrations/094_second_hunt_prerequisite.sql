-- The Getaway is everyone's second hunt (2026-12-03, approved by Mark).
--
-- Most hunts have fewer than 6 stops and the study's Survey 3 opens at the
-- 6th find, so every player gets one fixed second hunt: The Getaway (hunt
-- 43381cb6-b4de-4d17-b475-e29a398fe647). A player can't start it until they
-- have finished a first hunt: any other hunt with a completed play session of
-- theirs (src/lib/hunts/second-hunt.ts).
--
-- The start route (POST /api/v1/play/[huntId]/start) checks this first and
-- replies 409 needs_first_hunt; this trigger is the backstop for any insert
-- that skips the route. Same exceptions as the route:
--   - admins and researchers (users.role, as REVIEWER_ROLES in the app);
--   - the operator opt-out from 083, in one transaction:
--         begin; set local findamine.allow_locked_edits = 'on'; ...; commit;
--
-- The message must match NEEDS_FIRST_HUNT_DB_MESSAGE in second-hunt.ts: the
-- start route turns it into the same 409.
--
-- Only new sessions are checked (insert). Existing sessions, resumes and
-- updates are untouched. Rewrites nothing. Safe to run more than once.
--
-- Needs 083 (private.locked_edits_allowed).
-- Apply AFTER deploying the code that checks the rule in the start route:
-- the old route would turn this refusal into a 500. Then run the data change
-- that makes The Getaway startable any day (kept outside this public repo).

create or replace function private.guard_second_hunt_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.hunt_id <> '43381cb6-b4de-4d17-b475-e29a398fe647'::uuid then
    return new;
  end if;
  if private.locked_edits_allowed() then
    return new;
  end if;
  if exists (
    select 1 from public.users u
     where u.id = new.user_id and u.role in ('admin', 'researcher')
  ) then
    return new;
  end if;
  if exists (
    select 1 from public.play_sessions s
     where s.user_id = new.user_id
       and s.hunt_id <> new.hunt_id
       and s.status = 'completed'
  ) then
    return new;
  end if;

  raise exception 'Finish one other hunt before you start The Getaway.'
    using errcode = 'check_violation',
          hint = 'The Getaway is a second hunt. The player needs a completed play session on another hunt.';
end;
$$;

revoke all on function private.guard_second_hunt_start() from public, anon, authenticated;

drop trigger if exists play_sessions_second_hunt on public.play_sessions;
create trigger play_sessions_second_hunt
  before insert on public.play_sessions
  for each row
  execute function private.guard_second_hunt_start();

comment on function private.guard_second_hunt_start() is
  'The Getaway (second hunt) needs a finished first hunt: refuses a new play session on it until the player has a completed session on another hunt. Admins, researchers and the findamine.allow_locked_edits opt-out are let through.';
