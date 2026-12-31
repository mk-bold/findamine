"use client";

import { GroupWeekBoard } from "@/components/social/weekly/week-board";
import { useClientFlags } from "@/lib/features/client-flags";

/** This week's standings on the group page (issue #62). Nothing at all, not even while loading, when weekly boards are off. */
export function GroupBoardSlot({ groupId }: { groupId: string }) {
  const { weeklyBoards } = useClientFlags();
  if (!weeklyBoards) return null;
  return (
    <div className="mt-7 empty:hidden">
      <GroupWeekBoard groupId={groupId} />
    </div>
  );
}
