/** badge_types.code of the badge for winning a week (migration 110). */
export const WEEKLY_WINNER_BADGE = "WEEKLY_WINNER";

/**
 * The release switch for the weekly boards (issue #62): off unless the
 * deployment sets FINDAMINE_WEEKLY_BOARDS_ENABLED to exactly "1". While off,
 * the leaderboard page is as it was, the routes answer "not found" and the
 * weekly job closes nothing. A group's board also needs groups switched on
 * (lib/groups/flag.ts).
 *
 * Separate from groups because showing new boards to people in a running study
 * would change what the study measures. The rules in weekly-boards.ts leave
 * them out as well.
 */
export function weeklyBoardsEnabled(): boolean {
  return process.env.FINDAMINE_WEEKLY_BOARDS_ENABLED === "1";
}
