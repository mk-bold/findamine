"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { requestJson } from "@/app/login/auth-client";
import { Button } from "@/components/ui/button";
import { Collapse } from "@/components/ui/collapse";
import { memberActions, memberName, shortDate, sortMembers, type MemberActions } from "@/lib/groups/abilities";
import type { GroupDetail, GroupMemberView } from "@/lib/groups/read";
import { cn } from "@/lib/utils/cn";
import { ConfirmAction } from "./confirm-action";
import { CARD } from "./group-screen";
import { MemberIdentity } from "./member-identity";

const ROLE_ACTION = { moderator: "Make moderator", member: "Make a regular member" } as const;
const ROLE_NOTE = {
  moderator: "Moderators can invite people, turn off links and remove members.",
  member: "They'll stay in the group but can't invite or remove people.",
} as const;

/** The member list with what the viewer may do to each person. Rows with nothing to offer have no button. */
export function ManageMembers({ detail, onDone }: { detail: GroupDetail; onDone: (message: string) => void }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  return (
    <ul className={`${CARD} m-0 list-none overflow-hidden p-0`}>
      {sortMembers(detail.members).map((member) => (
        <ManagedMember
          key={member.user_id}
          groupId={detail.group.id}
          member={member}
          actions={memberActions(detail.group, member)}
          open={openRow === member.user_id}
          onToggle={() => setOpenRow(openRow === member.user_id ? null : member.user_id)}
          onDone={(message) => {
            setOpenRow(null);
            onDone(message);
          }}
        />
      ))}
    </ul>
  );
}

function ManagedMember({
  groupId,
  member,
  actions,
  open,
  onToggle,
  onDone,
}: {
  groupId: string;
  member: GroupMemberView;
  actions: MemberActions;
  open: boolean;
  onToggle: () => void;
  onDone: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = memberName(member);
  // Two people can go by one name, or by none, so the date is on every row.
  const joined = `Joined ${shortDate(member.joined_at)}`;
  const url = `/api/v1/groups/${groupId}/members/${member.user_id}`;
  const { newRole, remove } = actions;

  async function changeRole(role: "moderator" | "member") {
    setBusy(true);
    setError("");
    const result = await requestJson("PATCH", url, { role }, "We couldn't change that role. Please try again.");
    setBusy(false);
    if (result.ok) onDone(role === "moderator" ? `${name} is now a moderator.` : `${name} is now a regular member.`);
    else setError(result.error);
  }

  async function removeMember(): Promise<string | null> {
    const result = await requestJson("DELETE", url, undefined, "We couldn't remove them. Please try again.");
    if (!result.ok) return result.error;
    onDone(`${name} was removed from the group.`);
    return null;
  }

  return (
    <li className="border-t border-divider px-4 py-3.5 first:border-t-0">
      <div className="flex items-center gap-3">
        <MemberIdentity member={member} detail={joined} />
        {(newRole || remove) && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`Options for ${name}, ${joined.toLowerCase()}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-themed-border bg-surface text-themed-text transition-colors duration-150 hover:bg-themed-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            <ChevronDown className={cn("h-5 w-5 transition-transform duration-150", open && "rotate-180")} aria-hidden="true" />
          </button>
        )}
      </div>
      <Collapse open={open}>
        {/* Collapse clips its edges, so leave room for focus rings. */}
        <div className="-mx-1 flex flex-col gap-3 px-1 pb-1 pt-3.5">
          {newRole && (
            <div className="flex flex-col gap-1.5">
              <Button variant="secondary" disabled={busy} onClick={() => changeRole(newRole)} className="w-full sm:w-auto sm:self-start">
                {busy ? "Saving…" : ROLE_ACTION[newRole]}
              </Button>
              <p className="m-0 text-sm text-themed-muted">{ROLE_NOTE[newRole]}</p>
              {error && (
                <p role="alert" className="m-0 text-sm font-medium text-error">
                  {error}
                </p>
              )}
            </div>
          )}
          {remove && (
            <ConfirmAction
              label="Remove from group"
              question={`Remove ${name}?`}
              confirmLabel="Remove"
              busyLabel="Removing…"
              onConfirm={removeMember}
              className="w-full sm:w-auto sm:self-start"
            >
              They&apos;ll leave the group right away, and links made before now won&apos;t let them back in.
            </ConfirmAction>
          )}
        </div>
      </Collapse>
    </li>
  );
}
