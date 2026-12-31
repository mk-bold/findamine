-- 105: groups. A lasting set of players across hunts (issue #57).
--
-- Teams belong to one hunt; a group does not. Teams are untouched.
--
-- Rules this file holds on its own, whatever the API does:
--   * Adults only. An account may use groups when its role is on the allowlist
--     in private.is_group_adult and nothing on file says it is under 18. A
--     child, a teen, or a role added later is refused until it is listed.
--   * Nobody in a running study (private.in_running_study). Their access is
--     paused, not ended: memberships, roles and ownership stay as they are,
--     they can do nothing, and no other member can see them. All of it comes
--     back when the study is completed or they withdraw, with no change here.
--     Study tables are only read. Acting on a paused member gives the same
--     answer as for someone who left, so it can't be used to find out.
--   * Only active members can read a group or its members. No public read, no
--     directory, and no staff exception.
--   * At most 50 active members, also when two people join at once: every new
--     membership locks its group row before counting.
--   * One owner. A partial unique index allows no second one, and a deferred
--     check refuses to commit an active group without one.
--   * Membership is history. Leaving or being removed closes the row; joining
--     again adds a new one. 'left' and 'removed' stay distinguishable, so an
--     old invite cannot bring back someone who was removed.
--
-- Clients get SELECT only (through RLS). Every write goes through the
-- functions in section 5, which only the service role may call. Each takes the
-- acting user's id: the API must pass the signed-in caller's.
--
-- Lock order everywhere: the user row, then the group row. Group errors are
-- raised as SQLSTATE P0001 with a fixed message (group_full, ...), which
-- src/lib/groups/errors.ts turns into text for people.
--
-- Account deletion (071) scrubs the users row and sets deleted_at; the trigger
-- in section 4 then deletes the person's memberships in the same transaction
-- and hands over any group they owned.
--
-- Needs 004 (studies) and 066/072/076 (private.user_id, private.is_blocked_between).
-- Old code ignores these tables. Safe to run more than once.
-- Rollback at the end of the file.

-- ── 1. Tables ──────────────────────────────────────────────────

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'active',
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  archived_at timestamptz,
  constraint groups_name_length check (char_length(name) between 1 and 60),
  constraint groups_name_trimmed check (name = btrim(name)),
  constraint groups_status_check check (status in ('active', 'archived')),
  constraint groups_archived_at_check check ((status = 'archived') = (archived_at is not null))
);

-- clock_timestamp(), not now(): a request that waited for the group lock
-- started before the one it waited for, and history must stay in order.
create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null default 'member',
  status text not null default 'active',
  joined_at timestamptz not null default clock_timestamp(),
  left_at timestamptz,
  removed_by uuid references public.users(id) on delete set null,
  constraint group_members_role_check check (role in ('owner', 'moderator', 'member')),
  constraint group_members_status_check check (status in ('active', 'left', 'removed')),
  constraint group_members_left_at_check check ((status = 'active') = (left_at is null)),
  constraint group_members_dates_check check (left_at is null or left_at >= joined_at),
  constraint group_members_removed_by_check check (removed_by is null or status = 'removed')
);

comment on table public.groups is
  'Lasting groups of players across hunts. Invite-only, adults only. Written through the *_group* functions of migration 105.';
comment on table public.group_members is
  'One row per stay in a group. Closed (left / removed), never deleted, except when the account is deleted. No location is ever stored here.';

create unique index if not exists idx_group_members_one_active
  on public.group_members (group_id, user_id) where status = 'active';
create unique index if not exists idx_group_members_one_owner
  on public.group_members (group_id) where status = 'active' and role = 'owner';
create index if not exists idx_group_members_user
  on public.group_members (user_id, status);
create index if not exists idx_group_members_history
  on public.group_members (group_id, user_id, left_at);
create index if not exists idx_group_members_removed_by
  on public.group_members (removed_by) where removed_by is not null;
create index if not exists idx_groups_created_by on public.groups (created_by);

drop trigger if exists set_groups_updated_at on public.groups;
create trigger set_groups_updated_at
  before update on public.groups
  for each row execute function public.set_updated_at();

-- ── 2. Who may use groups, and who may read one ────────────────

-- Mirrors src/lib/groups/eligibility.ts.
create or replace function private.is_group_adult(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users u
    where u.id = p_user_id
      and u.deleted_at is null
      and u.role in ('adult', 'parent', 'teacher', 'hunt_creator', 'admin', 'researcher')
      and (u.date_of_birth is null or u.date_of_birth <= current_date - interval '18 years')
      and not exists (
        select 1 from public.user_profiles p
        where p.user_id = u.id
          and p.effective_band in ('primary', 'intermediate', 'teen')
      )
  );
$$;

-- Enrolled, not withdrawn, in a study that is still going. Until a protocol
-- covers groups, these people are kept out of them: a group shows its members
-- things their assigned condition may hide.
create or replace function private.in_running_study(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.study_enrollments e
    join public.treatment_studies s on s.id = e.study_id
    where e.user_id = p_user_id
      and e.withdrawn_at is null
      and s.status in ('active', 'paused')
  );
$$;

-- The same for many people, for the API. Service role only.
create or replace function public.users_in_running_study(p_user_ids uuid[])
returns table (user_id uuid)
language sql
stable
set search_path = ''
as $$
  select u.id from (select distinct unnest(p_user_ids) as id) u where private.in_running_study(u.id);
$$;

-- An adult whose account is in good standing and who is not in a running study.
create or replace function private.can_use_groups(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_group_adult(p_user_id)
    and exists (select 1 from public.users u where u.id = p_user_id and u.status = 'active')
    and not private.in_running_study(p_user_id);
$$;

-- Refuses anyone who may not use groups. Only someone who could otherwise use
-- them is told that the study is why.
create or replace function private.assert_can_use_groups(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.can_use_groups(p_user_id) then
    return;
  end if;
  if private.is_group_adult(p_user_id) and private.in_running_study(p_user_id) then
    raise exception 'group_paused_for_study' using errcode = 'P0001';
  end if;
  raise exception 'group_not_eligible' using errcode = 'P0001';
end;
$$;

-- The signed-in caller is an active, eligible member. SECURITY DEFINER so the
-- group_members policy can ask about group_members without recursing.
create or replace function private.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = p_group_id
      and m.user_id = private.user_id()
      and m.status = 'active'
  ) and private.can_use_groups(private.user_id());
$$;

-- Someone the signed-in caller may know is in a group with them. Answers only
-- about the caller's own groups, so it can't be used to ask who is in a study.
create or replace function private.is_seen_in_group(p_group_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_group_member(p_group_id) and not private.in_running_study(p_user_id);
$$;

revoke all on function private.in_running_study(uuid) from public, anon, authenticated;
revoke all on function public.users_in_running_study(uuid[]) from public, anon, authenticated;
revoke all on function private.assert_can_use_groups(uuid) from public, anon, authenticated;
revoke all on function private.is_seen_in_group(uuid, uuid) from public, anon;
grant execute on function private.in_running_study(uuid) to service_role;
grant execute on function public.users_in_running_study(uuid[]) to service_role;
grant execute on function private.assert_can_use_groups(uuid) to service_role;
grant execute on function private.is_seen_in_group(uuid, uuid) to authenticated, service_role;
revoke all on function private.is_group_adult(uuid) from public, anon, authenticated;
revoke all on function private.can_use_groups(uuid) from public, anon, authenticated;
revoke all on function private.is_group_member(uuid) from public, anon;
grant execute on function private.is_group_adult(uuid) to service_role;
grant execute on function private.can_use_groups(uuid) to service_role;
grant execute on function private.is_group_member(uuid) to authenticated, service_role;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;

revoke all on table public.groups, public.group_members from public, anon, authenticated;
grant select on table public.groups, public.group_members to authenticated;
grant select, insert, update, delete on table public.groups, public.group_members to service_role;

drop policy if exists "groups_select_member" on public.groups;
create policy "groups_select_member" on public.groups
  for select to authenticated
  using (private.is_group_member(id));

-- Current members only: who left or was removed is not shown to the group.
-- Someone the viewer blocked, or who blocked them, is left out, and so is
-- anyone in a running study.
drop policy if exists "group_members_select_member" on public.group_members;
create policy "group_members_select_member" on public.group_members
  for select to authenticated
  using (
    status = 'active'
    and private.is_seen_in_group(group_id, user_id)
    and not private.is_blocked_between(user_id, (select private.user_id()))
  );

-- ── 3. Invariants on the tables ────────────────────────────────

-- Every new membership, whoever writes it: eligible account, open group, a
-- free place. Closed rows are never reopened or moved.
create or replace function private.guard_group_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_members constant integer := 50;
  v_status text;
begin
  if tg_op = 'UPDATE' then
    if new.group_id <> old.group_id or new.user_id <> old.user_id
       or new.joined_at <> old.joined_at or old.status <> 'active' and new.status = 'active' then
      raise exception 'group_history_is_closed' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.status <> 'active' then
    return new;
  end if;

  -- The share lock makes a join and an account deletion take turns, so a join
  -- in flight cannot leave a membership behind for a deleted account.
  perform 1 from public.users where id = new.user_id for share;
  perform private.assert_can_use_groups(new.user_id);

  select status into v_status from public.groups where id = new.group_id for update;
  if not found then
    raise exception 'group_not_found' using errcode = 'P0001';
  end if;
  if v_status <> 'active' then
    raise exception 'group_archived' using errcode = 'P0001';
  end if;

  -- Counted after the lock: this statement sees every join that committed
  -- while we waited.
  if (select count(*) from public.group_members m
      where m.group_id = new.group_id and m.status = 'active') >= c_max_members then
    raise exception 'group_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_group_member on public.group_members;
create trigger guard_group_member
  before insert or update on public.group_members
  for each row execute function private.guard_group_member();

-- At commit: an active group has an owner (the index already rules out two).
create or replace function private.assert_group_has_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group_id uuid;
begin
  if tg_table_name = 'groups' then
    v_group_id := new.id;
  else
    v_group_id := coalesce(new.group_id, old.group_id);
  end if;
  if exists (select 1 from public.groups g where g.id = v_group_id and g.status = 'active')
     and not exists (
       select 1 from public.group_members m
       where m.group_id = v_group_id and m.status = 'active' and m.role = 'owner'
     ) then
    raise exception 'group_needs_owner' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

drop trigger if exists groups_have_owner on public.groups;
create constraint trigger groups_have_owner
  after insert or update on public.groups
  deferrable initially deferred
  for each row execute function private.assert_group_has_owner();

drop trigger if exists group_members_have_owner on public.group_members;
create constraint trigger group_members_have_owner
  after update or delete on public.group_members
  deferrable initially deferred
  for each row execute function private.assert_group_has_owner();

-- ── 4. Accounts that are deleted or stop being adults ──────────

-- Ends every active membership of the account. A group it owned goes to the
-- longest-standing moderator, else the longest-standing member, among those who
-- may use groups. Someone paused by a study inherits only when nobody else can:
-- the group is theirs when they return. With nobody left it is archived.
create or replace function private.release_group_memberships(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group_id uuid;
  v_role text;
  v_heir uuid;
begin
  for v_group_id in
    select m.group_id from public.group_members m
    where m.user_id = p_user_id and m.status = 'active'
    order by m.group_id
  loop
    perform 1 from public.groups g where g.id = v_group_id for update;

    -- Read the role under the lock: ownership may just have been handed over.
    update public.group_members m
      set status = 'left', left_at = clock_timestamp()
      where m.group_id = v_group_id and m.user_id = p_user_id and m.status = 'active'
      returning m.role into v_role;
    if not found or v_role <> 'owner' then
      continue;
    end if;

    select m.id into v_heir
      from public.group_members m
      where m.group_id = v_group_id and m.status = 'active' and private.is_group_adult(m.user_id)
        and exists (select 1 from public.users u where u.id = m.user_id and u.status = 'active')
      order by private.in_running_study(m.user_id), (m.role = 'moderator') desc, m.joined_at, m.id
      limit 1;
    if found then
      update public.group_members m set role = 'owner' where m.id = v_heir;
    else
      update public.groups g
        set status = 'archived', archived_at = clock_timestamp()
        where g.id = v_group_id and g.status = 'active';
    end if;
  end loop;
end;
$$;

create or replace function private.groups_on_account_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.release_group_memberships(old.id);
    return old;
  end if;
  if new.deleted_at is not null then
    perform private.release_group_memberships(new.id);
    -- Personal data goes with the account, as team memberships do (071).
    delete from public.group_members m where m.user_id = new.id;
  elsif not private.is_group_adult(new.id) then
    perform private.release_group_memberships(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists users_release_groups on public.users;
create trigger users_release_groups
  after update of deleted_at, role, date_of_birth on public.users
  for each row
  when (old.deleted_at is distinct from new.deleted_at
        or old.role is distinct from new.role
        or old.date_of_birth is distinct from new.date_of_birth)
  execute function private.groups_on_account_change();

drop trigger if exists users_release_groups_on_delete on public.users;
create trigger users_release_groups_on_delete
  before delete on public.users
  for each row execute function private.groups_on_account_change();

revoke all on function private.guard_group_member() from public, anon, authenticated;
revoke all on function private.assert_group_has_owner() from public, anon, authenticated;
revoke all on function private.release_group_memberships(uuid) from public, anon, authenticated;
revoke all on function private.groups_on_account_change() from public, anon, authenticated;

-- ── 5. Writes (service role only) ──────────────────────────────

-- Locks the actor, then the group, and returns the actor's role in it. A
-- caller who is not a member learns nothing: the group reads as not found.
create or replace function private.lock_group_as(p_group_id uuid, p_actor_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  perform 1 from public.users where id = p_actor_id for share;
  perform private.assert_can_use_groups(p_actor_id);
  perform 1 from public.groups where id = p_group_id for update;
  select m.role into v_role from public.group_members m
    where m.group_id = p_group_id and m.user_id = p_actor_id and m.status = 'active';
  if not found then
    raise exception 'group_not_found' using errcode = 'P0001';
  end if;
  return v_role;
end;
$$;

revoke all on function private.lock_group_as(uuid, uuid) from public, anon, authenticated;
grant execute on function private.lock_group_as(uuid, uuid) to service_role;

create or replace function public.create_group(p_owner_id uuid, p_name text)
returns public.groups
language plpgsql
set search_path = ''
as $$
declare
  v_group public.groups;
begin
  perform 1 from public.users where id = p_owner_id for share;
  perform private.assert_can_use_groups(p_owner_id);
  insert into public.groups (name, created_by) values (p_name, p_owner_id) returning * into v_group;
  insert into public.group_members (group_id, user_id, role) values (v_group.id, p_owner_id, 'owner');
  return v_group;
end;
$$;

-- The only way in besides creating a group. No open route calls it yet: the
-- invite routes (#58) will, after checking the invite.
-- p_invited_at is when that invite was created. Someone removed from the group
-- may come back only on an invite made after their removal.
create or replace function public.join_group(
  p_group_id uuid,
  p_user_id uuid,
  p_invited_at timestamptz default null
)
returns public.group_members
language plpgsql
set search_path = ''
as $$
declare
  v_member public.group_members;
begin
  perform 1 from public.users where id = p_user_id for share;
  perform private.assert_can_use_groups(p_user_id);
  perform 1 from public.groups where id = p_group_id for update;

  if exists (select 1 from public.group_members m
             where m.group_id = p_group_id and m.user_id = p_user_id and m.status = 'active') then
    raise exception 'group_already_member' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.group_members m
             where m.group_id = p_group_id and m.user_id = p_user_id and m.status = 'removed'
               and (p_invited_at is null or m.left_at >= p_invited_at)) then
    raise exception 'group_member_was_removed' using errcode = 'P0001';
  end if;

  -- guard_group_member checks that the group exists, is open and has room.
  insert into public.group_members (group_id, user_id) values (p_group_id, p_user_id)
    returning * into v_member;
  return v_member;
end;
$$;

create or replace function public.rename_group(p_group_id uuid, p_actor_id uuid, p_name text)
returns public.groups
language plpgsql
set search_path = ''
as $$
declare
  v_group public.groups;
begin
  if private.lock_group_as(p_group_id, p_actor_id) <> 'owner' then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  update public.groups set name = p_name
    where id = p_group_id and status = 'active' returning * into v_group;
  if not found then
    raise exception 'group_archived' using errcode = 'P0001';
  end if;
  return v_group;
end;
$$;

-- Members keep read access to an archived group; nothing else can change
-- except leaving it.
create or replace function public.archive_group(p_group_id uuid, p_actor_id uuid)
returns public.groups
language plpgsql
set search_path = ''
as $$
declare
  v_group public.groups;
begin
  if private.lock_group_as(p_group_id, p_actor_id) <> 'owner' then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  update public.groups set status = 'archived', archived_at = clock_timestamp()
    where id = p_group_id and status = 'active' returning * into v_group;
  if not found then
    raise exception 'group_archived' using errcode = 'P0001';
  end if;
  return v_group;
end;
$$;

create or replace function public.set_group_member_role(
  p_group_id uuid,
  p_actor_id uuid,
  p_user_id uuid,
  p_role text
)
returns public.group_members
language plpgsql
set search_path = ''
as $$
declare
  v_member public.group_members;
begin
  if private.lock_group_as(p_group_id, p_actor_id) <> 'owner' then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  -- Ownership moves only through transfer_group_ownership.
  if p_role is null or p_role not in ('moderator', 'member') then
    raise exception 'group_invalid_role' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.groups g where g.id = p_group_id and g.status = 'active') then
    raise exception 'group_archived' using errcode = 'P0001';
  end if;
  if p_user_id = p_actor_id then
    raise exception 'group_owner_must_transfer' using errcode = 'P0001';
  end if;
  if private.in_running_study(p_user_id) then
    raise exception 'group_member_not_found' using errcode = 'P0001';
  end if;
  update public.group_members set role = p_role
    where group_id = p_group_id and user_id = p_user_id and status = 'active'
    returning * into v_member;
  if not found then
    raise exception 'group_member_not_found' using errcode = 'P0001';
  end if;
  return v_member;
end;
$$;

-- The owner may remove anyone else; a moderator may remove plain members.
create or replace function public.remove_group_member(p_group_id uuid, p_actor_id uuid, p_user_id uuid)
returns public.group_members
language plpgsql
set search_path = ''
as $$
declare
  v_actor_role text;
  v_member public.group_members;
begin
  v_actor_role := private.lock_group_as(p_group_id, p_actor_id);
  if v_actor_role = 'member' then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  if p_user_id = p_actor_id then
    raise exception 'group_remove_self' using errcode = 'P0001';
  end if;
  if private.in_running_study(p_user_id) then
    raise exception 'group_member_not_found' using errcode = 'P0001';
  end if;
  select * into v_member from public.group_members
    where group_id = p_group_id and user_id = p_user_id and status = 'active';
  if not found then
    raise exception 'group_member_not_found' using errcode = 'P0001';
  end if;
  if v_member.role = 'owner' or (v_actor_role = 'moderator' and v_member.role <> 'member') then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  update public.group_members
    set status = 'removed', left_at = clock_timestamp(), removed_by = p_actor_id
    where id = v_member.id
    returning * into v_member;
  return v_member;
end;
$$;

create or replace function public.leave_group(p_group_id uuid, p_user_id uuid)
returns public.group_members
language plpgsql
set search_path = ''
as $$
declare
  v_role text;
  v_member public.group_members;
begin
  v_role := private.lock_group_as(p_group_id, p_user_id);
  if v_role = 'owner'
     and exists (select 1 from public.groups g where g.id = p_group_id and g.status = 'active') then
    raise exception 'group_owner_must_transfer' using errcode = 'P0001';
  end if;
  update public.group_members set status = 'left', left_at = clock_timestamp()
    where group_id = p_group_id and user_id = p_user_id and status = 'active'
    returning * into v_member;
  return v_member;
end;
$$;

-- The old owner stays on as a moderator.
create or replace function public.transfer_group_ownership(p_group_id uuid, p_actor_id uuid, p_user_id uuid)
returns public.group_members
language plpgsql
set search_path = ''
as $$
declare
  v_member public.group_members;
begin
  if private.lock_group_as(p_group_id, p_actor_id) <> 'owner' then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.groups g where g.id = p_group_id and g.status = 'active') then
    raise exception 'group_archived' using errcode = 'P0001';
  end if;
  if p_user_id = p_actor_id then
    raise exception 'group_already_owner' using errcode = 'P0001';
  end if;
  if private.in_running_study(p_user_id)
     or not exists (select 1 from public.group_members m
                 where m.group_id = p_group_id and m.user_id = p_user_id and m.status = 'active') then
    raise exception 'group_member_not_found' using errcode = 'P0001';
  end if;
  if not private.can_use_groups(p_user_id) then
    raise exception 'group_member_not_eligible' using errcode = 'P0001';
  end if;
  update public.group_members set role = 'moderator'
    where group_id = p_group_id and user_id = p_actor_id and status = 'active';
  update public.group_members set role = 'owner'
    where group_id = p_group_id and user_id = p_user_id and status = 'active'
    returning * into v_member;
  return v_member;
end;
$$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.create_group(uuid, text)',
    'public.join_group(uuid, uuid, timestamptz)',
    'public.rename_group(uuid, uuid, text)',
    'public.archive_group(uuid, uuid)',
    'public.set_group_member_role(uuid, uuid, uuid, text)',
    'public.remove_group_member(uuid, uuid, uuid)',
    'public.leave_group(uuid, uuid)',
    'public.transfer_group_ownership(uuid, uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;

-- Rollback (by hand; deletes every group and its history):
--   drop trigger if exists users_release_groups on public.users;
--   drop trigger if exists users_release_groups_on_delete on public.users;
--   drop function if exists public.create_group(uuid, text), public.join_group(uuid, uuid, timestamptz),
--     public.rename_group(uuid, uuid, text), public.archive_group(uuid, uuid),
--     public.set_group_member_role(uuid, uuid, uuid, text), public.remove_group_member(uuid, uuid, uuid),
--     public.leave_group(uuid, uuid), public.transfer_group_ownership(uuid, uuid, uuid);
--   drop table if exists public.group_members, public.groups;
--   drop function if exists private.lock_group_as(uuid, uuid), private.groups_on_account_change(),
--     private.release_group_memberships(uuid), private.assert_group_has_owner(),
--     private.guard_group_member(), private.is_group_member(uuid),
--     private.is_seen_in_group(uuid, uuid), private.assert_can_use_groups(uuid),
--     private.can_use_groups(uuid), private.is_group_adult(uuid),
--     public.users_in_running_study(uuid[]), private.in_running_study(uuid);
