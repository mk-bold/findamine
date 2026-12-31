import Leaderboard from "@/components/social/leaderboard";
import { LeaguePanel } from "@/components/social/league-panel";
import { LeaderboardViews, type GroupOption } from "@/components/social/weekly/leaderboard-views";
import { getViewerRow, type ViewerRow } from "@/lib/auth/viewer";
import { groupsEnabled } from "@/lib/groups/flag";
import { listMyGroups } from "@/lib/groups/read";
import { canViewRealNames } from "@/lib/social/real-names";
import { canUseWeeklyBoards } from "@/lib/social/weekly-boards";
import { weeklyBoardsEnabled } from "@/lib/social/weekly-flag";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

/**
 * The viewer's groups when they get weekly boards, else null: the page is then
 * the one it was before them. Also null when that can't be read, so a problem
 * here never takes the all-time board down.
 */
async function weeklyGroups(viewer: ViewerRow | null): Promise<GroupOption[] | null> {
  if (!viewer || !weeklyBoardsEnabled()) return null;
  try {
    const supabase = await createSupabaseServiceClient();
    if (!(await canUseWeeklyBoards(supabase, viewer))) return null;
    if (!groupsEnabled()) return [];
    return (await listMyGroups(supabase, viewer.id)).map(({ id, name }) => ({ id, name }));
  } catch (error) {
    console.error("Weekly boards left out of the leaderboard page:", error);
    return null;
  }
}

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Shared with the (app) layout's lookup for this request: no extra query.
  const [viewer, params] = await Promise.all([getViewerRow(), searchParams]);
  const groups = await weeklyGroups(viewer);

  const allTime = (
    <>
      <LeaguePanel />
      {/* Only admins and researchers are offered real names. */}
      <Leaderboard canShowRealNames={canViewRealNames(viewer)} />
    </>
  );

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <header className="mb-5">
        <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-themed-text text-balance">
          Leaderboard
        </h1>
        <p className="mt-1 text-base text-themed-muted">
          See where you stand, then go climb.
        </p>
      </header>
      {groups === null ? (
        allTime
      ) : (
        <LeaderboardViews
          groups={groups}
          initialView={params.view === "all-time" ? "all-time" : "week"}
          initialBoard={typeof params.board === "string" ? params.board : null}
        >
          {allTime}
        </LeaderboardViews>
      )}
    </main>
  );
}
