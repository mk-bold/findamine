/**
 * A group's board as one member may see it (issue #60), for the weekly boards
 * (#62). Pure: load the audience first.
 *
 *   const audience = await loadGroupAudience(supabase, groupId, viewerId);
 *   const ids = audience.members.filter((m) => m.onBoard || m.user_id === viewerId).map((m) => m.user_id);
 *   const scores = await ...weekly XP for ids, so private scores are not even loaded;
 *   return buildGroupBoard(audience, scores);
 *
 * Someone missing from a board hid themselves, does not share their score with
 * the viewer, blocked them (or the reverse), or has no score yet. The board
 * looks the same in every case, and the ranks and the total are worked out without them. So:
 *   * never show a total, a count or a rank worked out from the raw scores;
 *   * never list who is missing, or a member "with no score".
 */

import { competitionRanks, standingAmong, type ServerMe } from "@/lib/social/standing";
import type { AudienceMember } from "./audience";

/** All the board needs to know about its audience: a GroupAudience, or the people on another weekly board. */
export interface BoardAudience {
  viewerId: string;
  members: readonly Pick<AudienceMember, "user_id" | "display_name" | "avatar_url" | "onBoard">[];
}

/** At most one row per player. Rows of people who are not in the group are ignored. */
export interface GroupScore {
  user_id: string;
  score: number;
}

export interface GroupBoardEntry {
  user_id: string;
  /** Tied players share a rank: 1, 2, 2, 4. */
  rank: number;
  score: number;
  /** Null when the viewer may not see it. */
  display_name: string | null;
  avatar_url: string | null;
}

export interface GroupBoard {
  /** Best first. The viewer is in it unless they hid themselves or have no score. */
  entries: GroupBoardEntry[];
  /** Where the viewer stands among `entries`, also when they are hidden. Null without a score. */
  me: ServerMe | null;
  /** The sum of `entries`. */
  total_score: number;
  /** The viewer hid themselves from this group's board. Only they are told. */
  viewer_hidden: boolean;
}

export function buildGroupBoard(audience: BoardAudience, scores: readonly GroupScore[]): GroupBoard {
  const { viewerId } = audience;
  const listed = new Map(audience.members.filter((m) => m.onBoard).map((m) => [m.user_id, m]));
  const scored = scores.filter((s) => s.score > 0);
  // Ties are listed in a fixed order that says nothing about the players.
  const rows = scored
    .filter((s) => listed.has(s.user_id))
    .sort((a, b) => b.score - a.score || (a.user_id < b.user_id ? -1 : 1));
  const ranks = competitionRanks(rows);

  const own = scored.find((s) => s.user_id === viewerId);
  const others = rows.filter((s) => s.user_id !== viewerId);
  const standing = own ? standingAmong([...others, own], viewerId) : null;

  return {
    entries: rows.map((row, i) => {
      const { display_name = null, avatar_url = null } = listed.get(row.user_id) ?? {};
      return { user_id: row.user_id, rank: ranks[i], score: row.score, display_name, avatar_url };
    }),
    me: standing && { ...standing, tied: others.some((s) => s.score === standing.score) },
    total_score: rows.reduce((sum, row) => sum + row.score, 0),
    viewer_hidden: !listed.has(viewerId),
  };
}
