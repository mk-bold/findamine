-- Weekly XP from play (2026-12-31, issue #61).
--
-- public.get_weekly_xp() adds up what each player earned by playing between
-- two instants. It is the source for the weekly boards (issue #62) and for
-- GET /api/v1/gamification/weekly-xp. Nothing is stored and nothing existing is
-- changed: hunt scores and points_ledger rows are only read.
--
-- What counts
--   Only ledger rows with source_type 'challenge': one is written, out of 100,
--   when a player finishes a stop. This is an allowlist, so a new source counts
--   for nothing until it is added here. Left out on purpose:
--     referral, badge, bonus, kudos, streak, mentor, seasonal, adjustment
--                     not play. The referral welcome bonus is a 'bonus' row.
--     hunt_complete   the app never writes it (only the demo seed, 018, does).
--                     It stands for a whole hunt, so counting it would pay for
--                     the hunt's stops twice.
--   Also left out: hunts that hide scores, a creator's plays of their own hunts
--   (they know the answers), test accounts, deleted accounts.
--
-- Replays
--   Replaying a hunt is a new session and writes full ledger points again.
--   public.weekly_xp_replay_percent() is the one definition of what a repeat is
--   worth. Completions of a stop are numbered over all time, not just this week.
--
-- Weeks
--   The caller passes the week's start and end. What a week is (Monday 00:00
--   America/Denver) is defined once, in src/lib/social/weekly-xp.ts.
--
-- Safe to run more than once. Apply before deploying the code that calls it;
-- code deployed before this does not use any of it.

-- ── 1. The replay rule ─────────────────────────────────────────
create or replace function public.weekly_xp_replay_percent(p_completion_number bigint)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_completion_number
    when 1 then 100  -- first time this player finished the stop
    when 2 then 25   -- first replay
    else 0           -- every later replay
  end;
$$;

comment on function public.weekly_xp_replay_percent(bigint) is
  'The weekly XP replay rule, defined only here: percent of a stop''s points earned by a player''s nth completion of it, counted over all time (1st 100, 2nd 25, later 0).';

-- ── 2. Test accounts ───────────────────────────────────────────
-- Mirrors isTestAccount() in src/lib/research/study-config.ts. The two are
-- checked against the same cases in weekly-xp-sql.int.test.ts.
create or replace function public.is_test_account(p_email text, p_metadata jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_metadata->'demo_account' = 'true'::jsonb, false)
      or coalesce(p_metadata->'research_excluded' = 'true'::jsonb, false)
      or coalesce(lower(p_email) ~ '\.invalid\s*$', false);
$$;

comment on function public.is_test_account(text, jsonb) is
  'Demo, load-test, QA and research-excluded accounts. Mirrors isTestAccount() in src/lib/research/study-config.ts.';

-- ── 3. Indexes ─────────────────────────────────────────────────
-- Everyone's rows for one week.
create index if not exists idx_points_ledger_play_time
  on public.points_ledger (created_at)
  where source_type = 'challenge';

-- How often a player had finished a stop before: read from the index alone.
create index if not exists idx_points_ledger_play_stop
  on public.points_ledger (user_id, source_id, created_at)
  where source_type = 'challenge';

-- A given player's rows for one week use idx_points_user (migration 006).

-- ── 4. Weekly XP ───────────────────────────────────────────────
-- p_user_ids null means everyone; an empty array means nobody. Only players
-- with XP are returned, best first. Percentages are summed before rounding, so
-- many small replays don't each round up.
create or replace function public.get_weekly_xp(
  p_week_start timestamptz,
  p_week_end timestamptz,
  p_user_ids uuid[] default null,
  p_limit int default null,
  p_offset int default 0
)
returns table (user_id uuid, xp bigint)
language sql
stable
set search_path = ''
as $$
  with play as not materialized (
    -- The allowlist. The indexes above repeat it: change all three together.
    select pl.id, pl.user_id, pl.source_id as stop_id, pl.hunt_id, pl.amount, pl.created_at
    from public.points_ledger pl
    where pl.source_type = 'challenge'
      and pl.source_id is not null
  ),
  -- Two branches, of which only one ever runs, so that each has its own index.
  -- One "p_user_ids is null or ..." filter would read the whole week for
  -- everyone to answer for one player.
  this_week as (
    select p.*
    from (select distinct unnest(p_user_ids) as user_id) wanted
    join play p on p.user_id = wanted.user_id
    where p.created_at >= p_week_start and p.created_at < p_week_end
    union all
    select p.*
    from play p
    where p_user_ids is null
      and p.created_at >= p_week_start and p.created_at < p_week_end
  ),
  -- Completions from before the week, once per player and stop.
  stops as (
    select s.user_id, s.stop_id, earlier.completions
    from (select distinct w.user_id, w.stop_id from this_week w) s
    cross join lateral (
      select count(*) as completions
      from play p
      where p.user_id = s.user_id
        and p.stop_id = s.stop_id
        and p.created_at < p_week_start
    ) earlier
  ),
  numbered as (
    select
      w.user_id,
      w.hunt_id,
      w.amount,
      s.completions + row_number() over (
        partition by w.user_id, w.stop_id
        order by w.created_at, w.id
      ) as completion_number
    from this_week w
    join stops s on s.user_id = w.user_id and s.stop_id = w.stop_id
  )
  select
    n.user_id,
    round(sum(n.amount * public.weekly_xp_replay_percent(n.completion_number)) / 100.0)::bigint as xp
  from numbered n
  join public.users u on u.id = n.user_id
  join public.hunts h on h.id = n.hunt_id
  where u.deleted_at is null
    and h.created_by is distinct from n.user_id
    and not public.is_test_account(u.email, u.metadata)
    -- The app reads this flag by truthiness (!!metadata.hide_scores).
    and coalesce(h.metadata->'hide_scores', 'false'::jsonb)
        in ('false'::jsonb, 'null'::jsonb, '0'::jsonb, '""'::jsonb)
  group by n.user_id
  having round(sum(n.amount * public.weekly_xp_replay_percent(n.completion_number)) / 100.0) > 0
  order by xp desc, n.user_id
  limit p_limit
  offset greatest(coalesce(p_offset, 0), 0);
$$;

comment on function public.get_weekly_xp(timestamptz, timestamptz, uuid[], int, int) is
  'XP earned from play in [p_week_start, p_week_end) per player, best first, with replays reduced and a creator''s own hunts left out. Null p_user_ids means everyone. Applies no privacy settings: callers must before showing it to other players. Service role only.';

-- Returns other people's ids and points, with no privacy settings applied.
revoke all on function public.get_weekly_xp(timestamptz, timestamptz, uuid[], int, int) from public, anon, authenticated;
grant execute on function public.get_weekly_xp(timestamptz, timestamptz, uuid[], int, int) to service_role;

revoke all on function public.weekly_xp_replay_percent(bigint) from public, anon, authenticated;
grant execute on function public.weekly_xp_replay_percent(bigint) to service_role;

revoke all on function public.is_test_account(text, jsonb) from public, anon, authenticated;
grant execute on function public.is_test_account(text, jsonb) to service_role;
