/**
 * The weekly boards (issue #62): one for each of your groups, one for friends
 * and one for everyone. Weekly XP comes from the database with no privacy
 * applied (weekly-xp.ts); this decides, per viewer, who is on a board.
 *
 * Who can see weekly boards, and be on one: whoever may use groups, by the same
 * database rule (private.can_use_groups). Adults only, and nobody in a running
 * study. Teens are left out rather than shown by their initials: next to a
 * handful of friends initials are a name, and the all-time board they already
 * have is unchanged.
 *
 *   group      lib/groups/audience.ts decides, sharing agreement included
 *   friends    accepted friends and people the viewer follows
 *   everyone   the week's highest scorers
 *
 * On the last two, each person's own settings decide, as on the other
 * leaderboards: no score shared, not on the board; no name shared, "Anonymous".
 * Per-person exceptions and blocks count too. Being friends opens nothing by
 * itself.
 *
 * Ranks are worked out over the people the viewer can see, on every board.
 * Someone missing always looks the same as someone who didn't play, so nothing
 * here may hint at how many are missing (see lib/groups/board.ts).
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { loadGroupAudience, type GroupAudience } from "@/lib/groups/audience";
import { buildGroupBoard, type BoardAudience, type GroupBoard, type GroupScore } from "@/lib/groups/board";
import { canUseGroups, type GroupEligibilitySubject } from "@/lib/groups/eligibility";
import { isListed } from "@/lib/groups/read";
import { displayAvatarUrls } from "@/lib/media/avatar-display";
import { getBlockSets, hiddenUserIds } from "@/lib/moderation/blocks";
import { chunk, ID_BATCH_SIZE } from "@/lib/utils/chunk";
import { internalError } from "@/lib/utils/internal-error";
import { fetchAllRows } from "@/lib/utils/paginate";
import { canViewField, type VisibilityOverrides } from "@/lib/utils/privacy";
import { getViewerRelationships } from "@/lib/utils/viewer";
import type { ServerMe } from "./standing";
import { shiftXpWeek, xpWeekAt, type XpWeek } from "./weekly-xp";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** How many of the week's highest scorers the everyone board looks at. */
const EVERYONE_SCAN = 500;
/** Rows one board sends. The viewer's own standing comes separately. */
const BOARD_ROWS = 100;

export type OpenBoard = "friends" | "everyone";

export interface WeekEntry {
  /** Null when the viewer may not see who this is. */
  user_id: string | null;
  display_name: string | null;
  /** A short-lived link to the photo. Null when there is none, or the viewer may not see it or the name. */
  avatar_url: string | null;
  rank: number;
  xp: number;
  is_you: boolean;
}

export interface WeekStandings {
  entries: WeekEntry[];
  /** Where the viewer stands among `entries`, also when only they can see their row. */
  me: ServerMe | null;
}

export interface WeekBoard extends WeekStandings {
  week: { starts_at: string; ends_at: string };
  /** Group: the viewer hid themselves from its board. Everyone: they do not share their score with everyone. */
  your_row_hidden: boolean;
  /** Group boards only. */
  group: {
    /** Nobody else is in the group, as far as the viewer's member list shows. */
    just_you: boolean;
    /** The viewer may make invite links. */
    can_invite: boolean;
    /** Last week's final standings. Null until they are ready, and when there is nobody to show. */
    last_week: WeekStandings | null;
  } | null;
}

/** Whether this account gets weekly boards. Throws when that can't be read. */
export async function canUseWeeklyBoards(
  supabase: ServiceClient,
  user: GroupEligibilitySubject & { id: string }
): Promise<boolean> {
  // Children and teens need no query.
  if (!canUseGroups(user)) return false;
  const { data, error } = await supabase.rpc("can_use_weekly_boards", { p_user_id: user.id });
  if (error) throw internalError("weekly_boards.eligibility", error);
  return data === true;
}

/** XP for the players who may be on a weekly board, best first. No privacy applied. */
async function fetchBoardXp(
  supabase: ServiceClient,
  week: XpWeek,
  players: readonly string[] | "everyone"
): Promise<GroupScore[]> {
  if (players !== "everyone" && players.length === 0) return [];
  const { data, error } = await supabase.rpc("get_weekly_board_xp", {
    p_week_start: week.startsAt,
    p_week_end: week.endsAt,
    p_user_ids: players === "everyone" ? null : [...players],
    p_limit: players === "everyone" ? EVERYONE_SCAN : null,
  });
  if (error) throw internalError("weekly_boards.xp", error);
  return ((data || []) as { user_id: string; xp: number }[]).map((r) => ({ user_id: r.user_id, score: Number(r.xp) }));
}

interface PersonRow {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  profile_visibility: Record<string, string> | null;
  profile_visibility_overrides: VisibilityOverrides | null;
}

/** What each person's own settings let the viewer see. The viewer always sees themselves. */
async function loadPeople(supabase: ServiceClient, viewerId: string, userIds: readonly string[]): Promise<BoardAudience> {
  const blocked = hiddenUserIds(await getBlockSets(supabase, viewerId));
  const ids = [...new Set([...userIds, viewerId])].filter((id) => !blocked.has(id));
  const batches = await Promise.all(
    chunk(ids, ID_BATCH_SIZE).map(async (batch) => {
      const [people, relationships] = await Promise.all([
        supabase
          .from("users")
          .select("id, display_name, avatar_url, profile_visibility, profile_visibility_overrides")
          .in("id", batch),
        getViewerRelationships(viewerId, batch),
      ]);
      // An unread setting must not read as "everyone".
      if (people.error) throw internalError("weekly_boards.people", people.error);
      return ((people.data || []) as PersonRow[]).map((p) => {
        const sees = (field: string) =>
          canViewField(p.profile_visibility ?? undefined, relationships.get(p.id) ?? "public", field, {
            viewerId,
            overrides: p.profile_visibility_overrides,
          });
        return {
          user_id: p.id,
          display_name: sees("display_name") ? p.display_name : null,
          avatar_url: sees("avatar") ? p.avatar_url : null,
          onBoard: sees("total_score"),
        };
      });
    })
  );
  return { viewerId, members: batches.flat() };
}

/** Accepted friends and the people the viewer follows. */
async function friendIds(supabase: ServiceClient, viewerId: string): Promise<string[]> {
  const [friends, follows] = await Promise.all([
    fetchAllRows<{ requester_id: string; addressee_id: string }>((from, to) =>
      supabase
        .from("friend_connections")
        .select("requester_id, addressee_id")
        .or(`requester_id.eq.${viewerId},addressee_id.eq.${viewerId}`)
        .eq("status", "accepted")
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<{ followee_id: string }>((from, to) =>
      supabase
        .from("player_follows")
        .select("followee_id")
        .eq("follower_id", viewerId)
        .order("followee_id")
        .range(from, to)
    ),
  ]).catch((error: Error) => {
    throw internalError("weekly_boards.friends", error);
  });
  return [
    ...friends.map((f) => (f.requester_id === viewerId ? f.addressee_id : f.requester_id)),
    ...follows.map((f) => f.followee_id),
  ];
}

/** The rows a board sends. Signs only photos the audience rules let through, and only for people named here. */
async function toStandings(supabase: ServiceClient, board: GroupBoard, viewerId: string): Promise<WeekStandings> {
  const rows = board.entries.slice(0, BOARD_ROWS).map((e) =>
    // A photo gives away who it is, and so does its link: the path has their id.
    e.display_name === null ? { ...e, user_id: null, avatar_url: null, is_you: e.user_id === viewerId } : { ...e, is_you: e.user_id === viewerId }
  );
  const photos = await displayAvatarUrls(supabase, rows.map((r) => r.avatar_url));
  return {
    entries: rows.map((e) => ({
      user_id: e.user_id,
      display_name: e.display_name,
      avatar_url: (e.avatar_url && photos.get(e.avatar_url)) || null,
      rank: e.rank,
      xp: e.score,
      is_you: e.is_you,
    })),
    me: board.me,
  };
}

const weekOf = (week: XpWeek) => ({ starts_at: week.startsAt, ends_at: week.endsAt });

/** The people whose XP this viewer's board may use. Nobody else's is even loaded. */
const scorers = (audience: GroupAudience): string[] =>
  audience.members.filter((m) => m.onBoard || m.user_id === audience.viewerId).map((m) => m.user_id);

/**
 * Last week's stored result, for the people the viewer may see today: someone
 * who has since hidden, left, been blocked or entered a study is not in it.
 * It never says who won: whoever is shown first may not be the winner, and that
 * would give away that someone is missing.
 */
async function loadLastWeek(
  supabase: ServiceClient,
  groupId: string,
  audience: GroupAudience,
  week: XpWeek
): Promise<WeekStandings | null> {
  const { data, error } = await supabase.rpc("get_group_week_results", {
    p_group_id: groupId,
    p_week_start: week.key,
    p_user_ids: scorers(audience),
  });
  if (error) throw internalError("weekly_boards.last_week", error);
  const rows = (data || []) as { user_id: string; xp: number }[];
  const standings = await toStandings(
    supabase,
    buildGroupBoard(audience, rows.map((r) => ({ user_id: r.user_id, score: Number(r.xp) }))),
    audience.viewerId
  );
  return standings.entries.length === 0 && !standings.me ? null : standings;
}

/** One group's board. 404 unless the viewer is an active member. */
export async function loadGroupWeek(
  supabase: ServiceClient,
  groupId: string,
  viewerId: string,
  now: Date = new Date()
): Promise<WeekBoard> {
  const audience = await loadGroupAudience(supabase, groupId, viewerId);
  const week = xpWeekAt(now);
  const [scores, lastWeek] = await Promise.all([
    fetchBoardXp(supabase, week, scorers(audience)),
    loadLastWeek(supabase, groupId, audience, shiftXpWeek(week, -1)),
  ]);
  const board = buildGroupBoard(audience, scores);
  return {
    ...(await toStandings(supabase, board, viewerId)),
    week: weekOf(week),
    your_row_hidden: board.viewer_hidden,
    group: {
      just_you: audience.members.filter((m) => isListed(audience.viewerRole, m.blocked)).length <= 1,
      can_invite: audience.viewerRole !== "member",
      last_week: lastWeek,
    },
  };
}

/** The friends or everyone board. */
export async function loadOpenWeek(
  supabase: ServiceClient,
  kind: OpenBoard,
  viewerId: string,
  now: Date = new Date()
): Promise<WeekBoard> {
  const week = xpWeekAt(now);
  let audience: BoardAudience;
  let scores: GroupScore[];
  if (kind === "friends") {
    audience = await loadPeople(supabase, viewerId, await friendIds(supabase, viewerId));
    scores = await fetchBoardXp(
      supabase,
      week,
      audience.members.filter((m) => m.onBoard).map((m) => m.user_id)
    );
  } else {
    const [top, own] = await Promise.all([
      fetchBoardXp(supabase, week, "everyone"),
      fetchBoardXp(supabase, week, [viewerId]),
    ]);
    scores = [...top.filter((s) => s.user_id !== viewerId), ...own];
    audience = await loadPeople(supabase, viewerId, scores.map((s) => s.user_id));
  }
  return {
    ...(await toStandings(supabase, buildGroupBoard(audience, scores), viewerId)),
    week: weekOf(week),
    your_row_hidden: kind === "everyone" && !(await sharesScoreWithEveryone(supabase, viewerId)),
    group: null,
  };
}

async function sharesScoreWithEveryone(supabase: ServiceClient, userId: string): Promise<boolean> {
  const { data, error } = await supabase.from("users").select("profile_visibility").eq("id", userId).maybeSingle();
  if (error) throw internalError("weekly_boards.own_setting", error);
  return canViewField((data?.profile_visibility ?? undefined) as Record<string, string> | undefined, "public", "total_score");
}
