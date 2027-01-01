"use client";

import { useCallback, useState } from "react";
import { Flag } from "lucide-react";
import { postJson } from "@/app/login/auth-client";
import ReportDialog, { type ReportOutcome } from "@/components/moderation/report-dialog";
import { Button } from "@/components/ui/button";
import { useClientFlags } from "@/lib/features/client-flags";
import { blockConsequences, memberName, safetyTarget } from "@/lib/groups/abilities";
import type { GroupRole } from "@/lib/groups/membership";
import type { GroupMemberView } from "@/lib/groups/read";
import { ConfirmAction } from "./confirm-action";

/** What happened, for the page to announce. After a block the page loads its people again. */
export type SafetyOutcome = { message: string; blocked: boolean };

const UNBLOCK_HINT = "You can undo this in Settings, under Blocked players.";

/**
 * Report and block for one member, with the app's own reports and blocks.
 * Nothing for a row without a name (see safetyTarget).
 */
export function MemberSafety({
  member,
  viewerRole,
  onDone,
}: {
  member: GroupMemberView;
  viewerRole: GroupRole;
  onDone: (outcome: SafetyOutcome) => void;
}) {
  const [reporting, setReporting] = useState(false);
  const closeReport = useCallback(() => setReporting(false), []);
  const { weeklyBoards } = useClientFlags();
  const userId = safetyTarget(member);
  if (!userId) return null;
  const name = memberName(member);

  async function block(): Promise<string | null> {
    const result = await postJson("/api/v1/social/blocks", { user_id: userId }, "We couldn't block them. Please try again.");
    if (!result.ok) return result.error;
    onDone({ message: `You've blocked ${name}. ${UNBLOCK_HINT}`, blocked: true });
    return null;
  }

  function reported({ blocked }: ReportOutcome) {
    setReporting(false);
    onDone({
      message: blocked
        ? `Thanks for reporting. A moderator will review it. You've also blocked ${name}. ${UNBLOCK_HINT}`
        : "Thanks for reporting. A moderator will review it.",
      blocked,
    });
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => setReporting(true)} aria-label={`Report ${name}`} className="flex-1 sm:flex-none">
        <Flag className="h-4 w-4" aria-hidden="true" />
        Report
      </Button>
      <ConfirmAction
        label="Block"
        accessibleLabel={`Block ${name}`}
        question={`Block ${name}?`}
        confirmLabel="Block"
        busyLabel="Blocking…"
        onConfirm={block}
        className="flex-1 sm:flex-none"
      >
        {blockConsequences(name, viewerRole, member.role, weeklyBoards)}
      </ConfirmAction>
      {reporting && (
        <ReportDialog targetType="user" targetId={userId} subjectLabel={name} canBlock onClose={closeReport} onReported={reported} />
      )}
    </div>
  );
}

/** Report the group itself, for its name or what goes on in it. */
export function ReportGroup({ groupId, onDone }: { groupId: string; onDone: (outcome: SafetyOutcome) => void }) {
  const [reporting, setReporting] = useState(false);
  const closeReport = useCallback(() => setReporting(false), []);
  return (
    <>
      <Button variant="ghost" onClick={() => setReporting(true)} className="px-3 text-sm font-semibold text-themed-muted">
        <Flag className="h-4 w-4" aria-hidden="true" />
        Report this group
      </Button>
      {reporting && (
        <ReportDialog
          targetType="group"
          targetId={groupId}
          subjectLabel="this group"
          onClose={closeReport}
          onReported={() => {
            setReporting(false);
            onDone({ message: "Thanks for reporting. A moderator will review it.", blocked: false });
          }}
        />
      )}
    </>
  );
}
