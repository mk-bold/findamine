-- 110: weekly boards and their stored results (issue #62).
--
-- 1. get_weekly_board_xp: weekly XP (106) for the players who may be on a
-- weekly board at all. That is private.can_use_groups (105), the same rule as
-- groups: an adult account in good standing that is not in a running study.
-- Children, teens and study participants are never returned. It applies no
-- privacy settings; src/lib/social/weekly-boards.ts does, per viewer.
--
-- 2. Results. A job (/api/cron/weekly-results) closes each finished week once:
-- close_group_week stores what every group's members had earned when the week
-- ended, and gives the winners a badge.
--   * A row in group_weeks means the week is closed. It is written in the same
--     transaction as the standings, so running again, or two runs at once,
--     finds it and does nothing.
--   * Members are those who were in the group when the week ended, also if the
--     job runs days late.
--   * Nobody can change a result: every role, the service role included, may
--     only read these tables. Rows go away only with the membership they belong
--     to, which is deleted with the account, or with the group.
--   * Standings are stored for hidden members too, without a rank. They are
--     private: read them through get_group_week_results for the people the
--     viewer may see right now, and rank those.
--
-- 3. Winning goes by each member's own board. You win when somebody else you
-- can see earned XP and nobody you can see earned more, so ties win together.
-- Members you can't see (hidden, blocked either way, or an exception to their
-- score setting) count neither for nor against you: a win withheld because of
-- them, or given for beating them, would tell you that they were playing. It
-- also means that blocking a rival can't cost them their win. To win you must be
-- on the board for the group yourself: not hidden, and agreed to share your
-- score or showing it to everyone. The badge is given once per person, carries
-- no points, and names no group.
--
-- Nobody is told how many weeks they have won, not even themselves. A win is
-- settled when the week closes; the board shows who can be seen today. When
-- somebody ahead of you hides, blocks you, leaves or joins a study after the
-- close, the page says "You finished 1st", and a count that did not go up would
-- say that someone is missing. Counting from today's board instead makes the
-- count jump, over all past weeks, at the moment somebody goes. Waiting before
-- counting a week doesn't help: you remember where you finished. A number that
-- is safe to show comes from your own play only, such as the weeks you played
-- or your best week.
--
-- Needs 105, 106 and 108. Apply before deploying the code that uses it; older
-- code ignores it. Safe to run more than once. Rollback at the end of the file.

-- ── 1. Who and what a weekly board may use ─────────────────────

create or replace function public.get_weekly_board_xp(
  p_week_start timestamptz,
  p_week_end timestamptz,
  p_user_ids uuid[] default null,
  p_limit int default null
)
returns table (user_id uuid, xp bigint)
language sql
stable
set search_path = ''
as $$
  select w.user_id, w.xp
  from public.get_weekly_xp(p_week_start, p_week_end, p_user_ids) w
  where private.can_use_groups(w.user_id)
  order by w.xp desc, w.user_id
  limit p_limit;
$$;

comment on function public.get_weekly_board_xp(timestamptz, timestamptz, uuid[], int) is
  'get_weekly_xp for players who may be on weekly boards (private.can_use_groups). Null p_user_ids means everyone. Applies no privacy settings. Service role only.';

-- May this person see weekly boards?
create or replace function public.can_use_weekly_boards(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.can_use_groups(p_user_id);
$$;

-- ── 2. Results ─────────────────────────────────────────────────

create table if not exists public.group_weeks (
  week_start date primary key,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  closed_at timestamptz not null default clock_timestamp(),
  constraint group_weeks_monday_check check (extract(isodow from week_start) = 1),
  -- 167 and 169 hours in the weeks the clocks change.
  constraint group_weeks_length_check check (ends_at - starts_at between interval '167 hours' and interval '169 hours')
);

create table if not exists public.group_week_results (
  week_start date not null references public.group_weeks(week_start),
  group_id uuid not null references public.groups(id) on delete cascade,
  member_id uuid not null references public.group_members(id) on delete cascade,
  xp bigint not null,
  won boolean not null,
  primary key (group_id, week_start, member_id),
  constraint group_week_results_xp_check check (xp > 0)
);

comment on table public.group_weeks is
  'Weeks whose group results are final, by the Mountain Time date of their Monday.';
comment on table public.group_week_results is
  'What each member had earned when a week ended. Never changed. Includes members hidden from the board: apply the viewer''s rules before showing any of it.';

create index if not exists idx_group_week_results_member on public.group_week_results (member_id);

alter table public.group_weeks enable row level security;
alter table public.group_week_results enable row level security;
revoke all on table public.group_weeks, public.group_week_results from public, anon, authenticated, service_role;
grant select on table public.group_weeks, public.group_week_results to service_role;

insert into public.badge_types (code, name, description, icon_url, category, criteria) values
  ('WEEKLY_WINNER', 'Weekly Winner', 'You finished a week at the top of a group board.', '/badges/WEEKLY_WINNER.png',
   'competition', '{"type":"custom","rule":"weekly_group_winner"}')
-- A picture chosen since is kept.
on conflict (code) do update set icon_url = excluded.icon_url where badge_types.icon_url is null;

-- Closes one finished week for every group. Returns closed = false, and changes
-- nothing, when it was closed before.
--   p_week_start, p_starts_at, p_ends_at  the week, from src/lib/social/weekly-xp.ts
--   p_sharing_version                     the current GROUP_SHARING_VERSION
--   p_with_results                        false closes the week with no results,
--                                         for a week that ended before the boards
--                                         were switched on
create or replace function public.close_group_week(
  p_week_start date,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_sharing_version text,
  p_with_results boolean default true
)
returns table (closed boolean, results bigint, badges bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_results bigint := 0;
  v_badges bigint := 0;
begin
  if p_ends_at > now() then
    raise exception 'week_not_over' using errcode = 'P0001';
  end if;

  -- One close at a time, also for different weeks, so that nobody can be given
  -- the badge twice.
  perform pg_advisory_xact_lock(hashtext('public.close_group_week'));

  insert into public.group_weeks (week_start, starts_at, ends_at)
    values (p_week_start, p_starts_at, p_ends_at)
    on conflict (week_start) do nothing;
  if not found then
    return query select false, 0::bigint, 0::bigint;
    return;
  end if;

  if p_with_results then
    with roster as (
      select
        m.id as member_id,
        m.group_id,
        m.user_id,
        u.profile_visibility_overrides as exceptions,
        exists (
          select 1 from public.group_board_settings s
          where s.group_id = m.group_id and s.user_id = m.user_id and s.board_visibility = 'hidden'
        ) as hidden,
        (
          coalesce(u.profile_visibility->>'total_score', 'everyone') = 'everyone'
          or exists (
            select 1 from public.group_sharing_agreements a
            where a.member_id = m.id and a.version = p_sharing_version
          )
        ) as shares
      from public.group_members m
      join public.groups g on g.id = m.group_id
      join public.users u on u.id = m.user_id
      where m.joined_at < p_ends_at
        and (m.left_at is null or m.left_at >= p_ends_at)
        and (g.archived_at is null or g.archived_at >= p_ends_at)
    ),
    played as (
      select r.*, w.xp
      from roster r
      join public.get_weekly_board_xp(
        p_starts_at, p_ends_at,
        -- An empty array means nobody; null would mean everyone.
        coalesce((select array_agg(distinct user_id) from roster), '{}')
      ) w on w.user_id = r.user_id
    ),
    -- What each player's own board had on it besides themselves.
    rivals as (
      select me.member_id, max(o.xp) as best
      from played me
      join played o on o.group_id = me.group_id and o.member_id <> me.member_id
      where not o.hidden
        and case o.exceptions->(me.user_id::text)->>'total_score'
              when 'everyone' then true
              when 'class' then false
              when 'team' then false
              when 'nobody' then false
              else o.shares
            end
        and not exists (
          select 1 from public.user_blocks b
          where (b.blocker_id = me.user_id and b.blocked_id = o.user_id)
             or (b.blocker_id = o.user_id and b.blocked_id = me.user_id)
        )
      group by me.member_id
    )
    insert into public.group_week_results (week_start, group_id, member_id, xp, won)
      select
        p_week_start, p.group_id, p.member_id, p.xp,
        not p.hidden and p.shares and coalesce(p.xp >= r.best, false)
      from played p
      left join rivals r on r.member_id = p.member_id;
    get diagnostics v_results = row_count;

    insert into public.user_badges (user_id, badge_type_id)
      select distinct m.user_id, b.id
      from public.group_week_results r
      join public.group_members m on m.id = r.member_id
      join public.badge_types b on b.code = 'WEEKLY_WINNER'
      where r.week_start = p_week_start and r.won
        and not exists (
          select 1 from public.user_badges ub where ub.user_id = m.user_id and ub.badge_type_id = b.id
        );
    get diagnostics v_badges = row_count;
  end if;

  return query select true, v_results, v_badges;
end;
$$;

-- A closed week's results for the people asked for, best first. Pass only
-- those the viewer may see now, and the viewer. Someone who can't be on a weekly
-- board today is left out here too. It says nothing about who won, because
-- people may have hidden or left since, and "first, but not the winner" would
-- show that somebody did.
create or replace function public.get_group_week_results(
  p_group_id uuid,
  p_week_start date,
  p_user_ids uuid[]
)
returns table (user_id uuid, xp bigint)
language sql
stable
set search_path = ''
as $$
  select m.user_id, r.xp
  from public.group_week_results r
  join public.group_members m on m.id = r.member_id
  where r.group_id = p_group_id
    and r.week_start = p_week_start
    and m.user_id = any (p_user_ids)
    and private.can_use_groups(m.user_id)
  order by r.xp desc, m.user_id;
$$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.get_weekly_board_xp(timestamptz, timestamptz, uuid[], int)',
    'public.can_use_weekly_boards(uuid)',
    'public.close_group_week(date, timestamptz, timestamptz, text, boolean)',
    'public.get_group_week_results(uuid, date, uuid[])'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;

-- Rollback (by hand; deletes every stored result):
--   drop function if exists public.close_group_week(date, timestamptz, timestamptz, text, boolean),
--     public.get_group_week_results(uuid, date, uuid[]), public.can_use_weekly_boards(uuid),
--     public.get_weekly_board_xp(timestamptz, timestamptz, uuid[], int);
--   drop table if exists public.group_week_results, public.group_weeks;
--   delete from public.user_badges where badge_type_id = (select id from public.badge_types where code = 'WEEKLY_WINNER');
--   delete from public.badge_types where code = 'WEEKLY_WINNER';
