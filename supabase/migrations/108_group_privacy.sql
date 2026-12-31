-- 108: hiding yourself from a group's board (issue #60).
--
-- One setting per person per group: 'shown' (the default, stored as no row) or
-- 'hidden'. It can only hide. Whether a shown member's name, XP and finished
-- hunts reach a given viewer is still decided by that member's own privacy
-- settings (src/lib/groups/audience.ts).
--
--   * It has its own table because every member may read group_members, and a
--     column there would tell the group who is hidden. Clients get no access
--     to this table at all, not even to their own row: the API reads it.
--   * It is keyed by group and person, not by one stay in the group, so
--     someone who hid, left (or was removed) and came back is still hidden.
--     Coming back never shows a person who had chosen not to be shown.
--   * It works in an archived group too, since members can still read one.
--   * It goes when the person's memberships go, which is on account deletion.
--
-- Also adds the count of finished hunts, so a member list needs one query.
--
-- Needs 105. Apply before deploying the code that reads it: the group page
-- fails without it. Older code ignores it. Safe to run more than once.
-- Rollback at the end of the file.

create table if not exists public.group_board_settings (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  board_visibility text not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (group_id, user_id),
  constraint group_board_settings_visibility_check check (board_visibility in ('shown', 'hidden'))
);

comment on table public.group_board_settings is
  'Who hid themselves from a group''s board. No row means shown. Never expose to other members, owners and moderators included.';

create index if not exists idx_group_board_settings_user on public.group_board_settings (user_id);

alter table public.group_board_settings enable row level security;
revoke all on table public.group_board_settings from public, anon, authenticated;
grant select, insert, update, delete on table public.group_board_settings to service_role;

-- Changes the caller's OWN setting; there is no parameter for anyone else's.
-- The API must pass the signed-in user as p_actor_id.
create or replace function public.set_group_board_visibility(
  p_group_id uuid,
  p_actor_id uuid,
  p_visibility text
)
returns text
language plpgsql
set search_path = ''
as $$
begin
  -- Refuses anyone who is not an active, eligible member (105).
  perform private.lock_group_as(p_group_id, p_actor_id);
  insert into public.group_board_settings as s (group_id, user_id, board_visibility)
    values (p_group_id, p_actor_id, p_visibility)
    on conflict (group_id, user_id) do update
      set board_visibility = excluded.board_visibility, updated_at = clock_timestamp()
      where s.board_visibility <> excluded.board_visibility;
  return p_visibility;
end;
$$;

-- Memberships are only ever deleted with the account (105, section 4). The
-- users row survives that, so its foreign key alone would leave this behind.
create or replace function private.forget_group_board_setting()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.group_board_settings s
    where s.group_id = old.group_id and s.user_id = old.user_id
      and not exists (select 1 from public.group_members m
                      where m.group_id = old.group_id and m.user_id = old.user_id);
  return null;
end;
$$;

drop trigger if exists group_members_forget_board_setting on public.group_members;
create trigger group_members_forget_board_setting
  after delete on public.group_members
  for each row execute function private.forget_group_board_setting();

-- Different hunts each player has finished; a replay does not count again.
-- Players with none are absent. Applies no privacy settings: pass only ids the
-- viewer may see this for.
create or replace function public.get_finished_hunt_counts(p_user_ids uuid[])
returns table (user_id uuid, finished_hunts bigint)
language sql
stable
set search_path = ''
as $$
  select s.user_id, count(distinct s.hunt_id)
  from public.play_sessions s
  where s.user_id = any (p_user_ids) and s.status = 'completed'
  group by s.user_id;
$$;

revoke all on function private.forget_group_board_setting() from public, anon, authenticated;
revoke all on function public.set_group_board_visibility(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_group_board_visibility(uuid, uuid, text) to service_role;
revoke all on function public.get_finished_hunt_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.get_finished_hunt_counts(uuid[]) to service_role;

-- Rollback (by hand; everyone who hid themselves is shown again):
--   drop trigger if exists group_members_forget_board_setting on public.group_members;
--   drop function if exists private.forget_group_board_setting(),
--     public.set_group_board_visibility(uuid, uuid, text), public.get_finished_hunt_counts(uuid[]);
--   drop table if exists public.group_board_settings;
