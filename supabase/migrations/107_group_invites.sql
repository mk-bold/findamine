-- 107: invite links for groups (issue #58).
--
-- An owner or moderator makes a link; whoever opens it sees a preview and may
-- then join. Joining still goes through public.join_group (105), so the
-- 50-member limit, the adults-only rule and "someone who was removed needs a
-- newer invite" hold here too.
--
-- Rules this file holds on its own, whatever the API does:
--   * A link lasts 1, 7 or 30 days, and a group has at most 5 live ones.
--   * A link is only as good as its maker's standing. When the maker leaves,
--     is removed or demoted, or deletes the account, their live links are
--     cancelled in the same transaction, and getting the role back does not
--     revive them. While the maker is suspended, or in a running study, the
--     links are refused and don't count towards the 5.
--     Handing over ownership keeps them: the old owner stays a moderator.
--   * The preview function gives away the minimum: see preview_group_invite.
--   * Clients cannot read or write these tables at all. The codes are secrets,
--     and who invited whom is not shown to the group.
--
-- History: links are cancelled, never deleted, and group_invite_uses ties a
-- membership to its link, so "who invited whom, and when" is
--   group_invite_uses -> group_members (user_id, joined_at)
--                     -> group_invites (created_by, created_at).
-- Account deletion removes the person from it: their memberships go (105) and
-- take their uses along, and their name comes off the links they made. The
-- people they invited keep a use that points at a link without a maker.
--
-- Lock order as in 105: the user row, then the group row, then invites.
-- Needs 105. Old code ignores these tables. Safe to run more than once.
-- Rollback at the end of the file.

-- ── 1. Tables ──────────────────────────────────────────────────

create table if not exists public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  -- 128 random bits in hex, made by the API (src/lib/groups/invites.ts).
  code text not null unique,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  -- Null on a cancelled link: it ended because of its maker's standing.
  cancelled_by uuid references public.users(id) on delete set null,
  constraint group_invites_code_format check (code ~ '^[0-9a-f]{32}$'),
  constraint group_invites_dates_check check (expires_at > created_at),
  constraint group_invites_cancelled_by_check check (cancelled_by is null or cancelled_at is not null),
  constraint group_invites_live_has_maker check (created_by is not null or cancelled_at is not null)
);

create table if not exists public.group_invite_uses (
  member_id uuid primary key references public.group_members(id) on delete cascade,
  invite_id uuid not null references public.group_invites(id) on delete cascade
);

comment on table public.group_invites is
  'Invite links to groups. Cancelled or expired, never deleted. Holds secrets: no client access.';
comment on table public.group_invite_uses is
  'Which invite a stay in a group came from. No client access.';

create index if not exists idx_group_invites_group on public.group_invites (group_id, created_at);
create index if not exists idx_group_invites_created_by on public.group_invites (created_by);
create index if not exists idx_group_invites_cancelled_by
  on public.group_invites (cancelled_by) where cancelled_by is not null;
create index if not exists idx_group_invite_uses_invite on public.group_invite_uses (invite_id);

alter table public.group_invites enable row level security;
alter table public.group_invite_uses enable row level security;
revoke all on table public.group_invites, public.group_invite_uses from public, anon, authenticated;
grant select, insert, update, delete on table public.group_invites, public.group_invite_uses to service_role;

-- ── 2. Links end with their maker's standing ───────────────────

create or replace function private.cancel_invites_of_former_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.group_invites i
    set cancelled_at = clock_timestamp()
    where i.group_id = old.group_id and i.created_by = old.user_id and i.cancelled_at is null;
  return null;
end;
$$;

drop trigger if exists group_members_cancel_invites on public.group_members;
create trigger group_members_cancel_invites
  after update of status, role on public.group_members
  for each row
  when (old.status = 'active' and old.role in ('owner', 'moderator')
        and (new.status <> 'active' or new.role = 'member'))
  execute function private.cancel_invites_of_former_manager();

-- Account deletion keeps a scrubbed users row (071), so the foreign keys alone
-- would leave the id behind.
create or replace function private.forget_group_invite_maker()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.group_invites
    set created_by = null, cancelled_at = coalesce(cancelled_at, clock_timestamp())
    where created_by = new.id;
  update public.group_invites set cancelled_by = null where cancelled_by = new.id;
  return null;
end;
$$;

drop trigger if exists users_scrub_group_invites on public.users;
create trigger users_scrub_group_invites
  after update of deleted_at on public.users
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.forget_group_invite_maker();

revoke all on function private.cancel_invites_of_former_manager() from public, anon, authenticated;
revoke all on function private.forget_group_invite_maker() from public, anon, authenticated;

-- ── 3. What a link does for one person ─────────────────────────

-- The one place that decides, for the preview and for joining alike. A null
-- user is a signed-out visitor. States: open, in_study, not_eligible, not_found,
-- already_member, archived, cancelled, expired, removed, full.
create or replace function private.group_invite_state(p_code text, p_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_invite public.group_invites;
begin
  -- First, so that a child, a teen or someone in a running study learns nothing
  -- else, not even that a code is real.
  if p_user_id is not null and not private.can_use_groups(p_user_id) then
    return case when private.is_group_adult(p_user_id) and private.in_running_study(p_user_id)
      then 'in_study' else 'not_eligible' end;
  end if;
  select * into v_invite from public.group_invites i where i.code = p_code;
  if not found then
    return 'not_found';
  end if;
  if exists (select 1 from public.group_members m
             where m.group_id = v_invite.group_id and m.user_id = p_user_id and m.status = 'active') then
    return 'already_member';
  end if;
  if exists (select 1 from public.groups g where g.id = v_invite.group_id and g.status <> 'active') then
    return 'archived';
  end if;
  if v_invite.cancelled_at is not null or not private.can_use_groups(v_invite.created_by) then
    return 'cancelled';
  end if;
  if v_invite.expires_at <= clock_timestamp() then
    return 'expired';
  end if;
  -- Same comparison as public.join_group.
  if exists (select 1 from public.group_members m
             where m.group_id = v_invite.group_id and m.user_id = p_user_id and m.status = 'removed'
               and m.left_at >= v_invite.created_at) then
    return 'removed';
  end if;
  -- The limit itself is enforced by private.guard_group_member (105).
  if (select count(*) from public.group_members m
      where m.group_id = v_invite.group_id and m.status = 'active') >= 50 then
    return 'full';
  end if;
  return 'open';
end;
$$;

revoke all on function private.group_invite_state(text, uuid) from public, anon, authenticated;
grant execute on function private.group_invite_state(text, uuid) to service_role;

-- What the invite page may show. Never lists members. The count leaves out
-- anyone in a running study, as the member list does. A full group shows no
-- count: a number under 50 next to "full" would give those people away.
--   signed out:  the state, and the group's name while the link works
--   signed in:   also the member count and who made the link, while the link
--                works or the group is merely full
--   a member:    the name and count of their own group
--   otherwise:   the state alone
create or replace function public.preview_group_invite(p_code text, p_user_id uuid default null)
returns table (state text, group_name text, member_count integer, invited_by uuid)
language plpgsql
set search_path = ''
as $$
begin
  state := private.group_invite_state(p_code, p_user_id);
  if state = 'open' or (p_user_id is not null and state in ('full', 'already_member')) then
    select g.name,
           case when p_user_id is not null and state <> 'full' then
             (select count(*)::integer from public.group_members m where m.group_id = g.id and m.status = 'active'
                and not private.in_running_study(m.user_id))
           end,
           case when p_user_id is not null and state <> 'already_member' then i.created_by end
      into group_name, member_count, invited_by
      from public.group_invites i join public.groups g on g.id = i.group_id
      where i.code = p_code;
  end if;
  return next;
end;
$$;

-- ── 4. Writes (service role only) ──────────────────────────────

create or replace function public.create_group_invite(
  p_group_id uuid,
  p_actor_id uuid,
  p_code text,
  p_days integer
)
returns public.group_invites
language plpgsql
set search_path = ''
as $$
declare
  c_max_live constant integer := 5;
  v_now timestamptz;
  v_invite public.group_invites;
begin
  if private.lock_group_as(p_group_id, p_actor_id) not in ('owner', 'moderator') then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.groups g where g.id = p_group_id and g.status = 'active') then
    raise exception 'group_archived' using errcode = 'P0001';
  end if;
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'group_invite_bad_lifetime' using errcode = 'P0001';
  end if;
  v_now := clock_timestamp();
  if (select count(*) from public.group_invites i
      where i.group_id = p_group_id and i.cancelled_at is null and i.expires_at > v_now
        and private.can_use_groups(i.created_by)) >= c_max_live then
    raise exception 'group_invite_limit' using errcode = 'P0001';
  end if;
  insert into public.group_invites (group_id, code, created_by, created_at, expires_at)
    values (p_group_id, p_code, p_actor_id, v_now, v_now + make_interval(days => p_days))
    returning * into v_invite;
  return v_invite;
end;
$$;

-- Any owner or moderator may cancel any of the group's links. Cancelling one
-- that already ended is fine and keeps the first record of it.
create or replace function public.cancel_group_invite(p_group_id uuid, p_actor_id uuid, p_invite_id uuid)
returns public.group_invites
language plpgsql
set search_path = ''
as $$
declare
  v_invite public.group_invites;
begin
  if private.lock_group_as(p_group_id, p_actor_id) not in ('owner', 'moderator') then
    raise exception 'group_not_allowed' using errcode = 'P0001';
  end if;
  update public.group_invites i
    set cancelled_at = clock_timestamp(), cancelled_by = p_actor_id
    where i.id = p_invite_id and i.group_id = p_group_id and i.cancelled_at is null;
  select * into v_invite from public.group_invites i
    where i.id = p_invite_id and i.group_id = p_group_id;
  if not found then
    raise exception 'group_invite_not_found' using errcode = 'P0001';
  end if;
  return v_invite;
end;
$$;

-- The state is read after the locks, so a link cancelled, a place taken or a
-- member removed while this waited is seen. Refusals are 'group_invite_<state>'.
create or replace function public.join_group_with_invite(p_code text, p_user_id uuid)
returns public.groups
language plpgsql
set search_path = ''
as $$
declare
  v_state text;
  v_invite public.group_invites;
  v_member public.group_members;
  v_group public.groups;
begin
  perform 1 from public.users where id = p_user_id for share;
  select * into v_invite from public.group_invites i where i.code = p_code;
  perform 1 from public.groups where id = v_invite.group_id for update;

  v_state := private.group_invite_state(p_code, p_user_id);
  if v_state <> 'open' then
    raise exception '%', 'group_invite_' || v_state using errcode = 'P0001';
  end if;

  v_member := public.join_group(v_invite.group_id, p_user_id, v_invite.created_at);
  insert into public.group_invite_uses (member_id, invite_id) values (v_member.id, v_invite.id);
  select * into v_group from public.groups g where g.id = v_invite.group_id;
  return v_group;
end;
$$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.preview_group_invite(text, uuid)',
    'public.create_group_invite(uuid, uuid, text, integer)',
    'public.cancel_group_invite(uuid, uuid, uuid)',
    'public.join_group_with_invite(text, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;

-- Rollback (by hand; deletes every invite and the record of who used it):
--   drop trigger if exists group_members_cancel_invites on public.group_members;
--   drop trigger if exists users_scrub_group_invites on public.users;
--   drop function if exists public.preview_group_invite(text, uuid),
--     public.create_group_invite(uuid, uuid, text, integer),
--     public.cancel_group_invite(uuid, uuid, uuid), public.join_group_with_invite(text, uuid);
--   drop table if exists public.group_invite_uses, public.group_invites;
--   drop function if exists private.group_invite_state(text, uuid),
--     private.cancel_invites_of_former_manager(), private.forget_group_invite_maker();
