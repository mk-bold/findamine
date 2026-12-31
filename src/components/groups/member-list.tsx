"use client";

import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { Collapse } from "@/components/ui/collapse";
import { countOf, memberName, safetyTarget, sortMembers } from "@/lib/groups/abilities";
import type { GroupDetail, GroupMemberView } from "@/lib/groups/read";
import { CARD } from "./group-screen";
import { MemberIdentity } from "./member-identity";
import { MemberSafety, type SafetyOutcome } from "./member-options";

/** Everyone in the group, on its own page. Names are not links: a profile shows more than the group shares. */
export function MemberList({ detail, onDone }: { detail: GroupDetail; onDone: (outcome: SafetyOutcome) => void }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  return (
    <ul className={`${CARD} m-0 list-none overflow-hidden p-0`}>
      {sortMembers(detail.members).map((member) => (
        <MemberRow
          key={member.member_id}
          member={member}
          detail={detail}
          open={openRow === member.member_id}
          onToggle={() => setOpenRow(openRow === member.member_id ? null : member.member_id)}
          onDone={(outcome) => {
            setOpenRow(null);
            onDone(outcome);
          }}
        />
      ))}
    </ul>
  );
}

function MemberRow({
  member,
  detail,
  open,
  onToggle,
  onDone,
}: {
  member: GroupMemberView;
  detail: GroupDetail;
  open: boolean;
  onToggle: () => void;
  onDone: (outcome: SafetyOutcome) => void;
}) {
  // The API sends null when there is nothing to show; say nothing then.
  const finished = member.finished_hunts === null ? null : `${countOf(member.finished_hunts, "hunt")} finished`;
  return (
    <li className="border-t border-divider px-4 py-3.5 first:border-t-0">
      <div className="flex items-center gap-[12px]">
        <MemberIdentity member={member} detail={finished} />
        {safetyTarget(member) && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`Options for ${memberName(member)}`}
            className="-mr-2 flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-themed-muted transition-colors duration-150 hover:bg-themed-bg hover:text-themed-text aria-expanded:bg-themed-bg aria-expanded:text-themed-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
          >
            <Ellipsis className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {/* Collapse clips its edges, so it is wider than the row to leave room for focus rings. */}
      <div className="-mx-1.5">
        <Collapse open={open}>
          <div className="px-1.5 pb-1.5 pt-3.5">
            <MemberSafety member={member} viewerRole={detail.group.your_role} onDone={onDone} />
          </div>
        </Collapse>
      </div>
    </li>
  );
}
