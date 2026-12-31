"use client";

import { useEffect, useRef, useState } from "react";
import { Settings2, UserPlus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { TopoCover, toneForHunt } from "@/components/ui/topo-cover";
import { countOf, groupAbilities, sortMembers } from "@/lib/groups/abilities";
import type { GroupDetail, GroupMemberView } from "@/lib/groups/read";
import { useGroupLoad } from "@/lib/groups/use-group-load";
import { GroupBoardSlot } from "./group-board-slot";
import { GroupHuntSlot } from "./group-hunt-slot";
import { CARD, GROUP_HEADING, GroupLoadState, GroupScreen, SECTION_HEADING } from "./group-screen";
import { MemberAvatar } from "./member-identity";
import { MemberList } from "./member-list";
import { ReportGroup, type SafetyOutcome } from "./member-options";
import { SharingUpdate } from "./sharing-update";

/** Faces shown on the header; the whole list is further down. */
const FACES = 4;

/** /groups/[id]: who is in the group and what it is up to. */
export function GroupHome({ groupId, justJoined = false }: { groupId: string; justJoined?: boolean }) {
  const { load, reload, retry } = useGroupLoad<GroupDetail>(`/api/v1/groups/${groupId}`);
  if (load.status !== "ready") {
    return (
      <GroupScreen back={{ href: "/groups" }}>
        <GroupLoadState load={load} retry={retry} what="the group" skeleton={<HomeSkeleton />} />
      </GroupScreen>
    );
  }
  return <GroupHomeReady detail={load.data} justJoined={justJoined} reload={reload} />;
}

export function GroupHomeReady({
  detail,
  justJoined,
  reload,
}: {
  detail: GroupDetail;
  justJoined: boolean;
  reload: () => void;
}) {
  const { group, sharing_agreed: agreed } = detail;
  const [notice, setNotice] = useState<{ text: string } | null>(justJoined ? { text: `You're in. Welcome to ${group.name}.` } : null);
  const [boardRound, setBoardRound] = useState(0);
  const status = useRef<HTMLParagraphElement>(null);
  const members = sortMembers(detail.members);
  const can = groupAbilities(group);
  const open = group.status === "active";

  // Whatever was pressed to get here is gone, so take the reader to the news.
  useEffect(() => {
    if (notice) status.current?.focus();
  }, [notice]);

  function safetyDone({ message, blocked }: SafetyOutcome) {
    setNotice({ text: message });
    if (!blocked) return;
    reload();
    // A new board, not a refresh of this one: they must not stay on it if that fails.
    setBoardRound((n) => n + 1);
  }

  return (
    <GroupScreen back={{ href: "/groups" }}>
      {notice && (
        <p
          ref={status}
          tabIndex={-1}
          className="m-0 mb-4 rounded-2xl bg-juniper-tint px-4 py-3 text-base font-semibold text-juniper-deep outline-none [overflow-wrap:anywhere]"
        >
          {notice.text}
        </p>
      )}
      <header className={`${CARD} overflow-hidden`}>
        <TopoCover tone={toneForHunt(group.id)} className="h-20" />
        <div className="px-5 pb-5">
          <Faces members={members} />
          <h1 className={`${GROUP_HEADING} mt-3`}>{group.name}</h1>
          <p className="m-0 mt-1 text-base tabular-nums text-themed-muted">
            {open ? countOf(group.member_count, "member") : "This group is archived. Nobody new can join."}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {can.invite && (
              <ButtonLink href={`/groups/${group.id}/invite`} className="flex-1 whitespace-nowrap sm:flex-none">
                <UserPlus className="h-5 w-5" aria-hidden="true" />
                Invite people
              </ButtonLink>
            )}
            <ButtonLink href={`/groups/${group.id}/settings`} variant="secondary" className="flex-1 whitespace-nowrap sm:flex-none">
              <Settings2 className="h-5 w-5" aria-hidden="true" />
              {can.manageMembers ? "Manage" : "Your settings"}
            </ButtonLink>
          </div>
        </div>
      </header>

      {open && !agreed && (
        <SharingUpdate
          groupId={group.id}
          onAgreed={() => {
            setNotice({ text: "Thanks. That's saved." });
            reload();
          }}
        />
      )}

      {open && <GroupBoardSlot key={boardRound} groupId={group.id} />}
      {open && <GroupHuntSlot groupId={group.id} />}

      <section aria-labelledby="group-members" className="mt-7">
        <h2 id="group-members" className={`${SECTION_HEADING} px-1 pb-3`}>
          Members
        </h2>
        <MemberList detail={detail} onDone={safetyDone} />
        {members.length === 1 && can.invite && (
          <p className="m-0 mt-3 px-1 text-base text-themed-muted">It&apos;s just you here right now. Send an invite link to get your people in.</p>
        )}
        {group.your_role !== "owner" && (
          <div className="mt-2 flex justify-end">
            <ReportGroup groupId={group.id} onDone={safetyDone} />
          </div>
        )}
      </section>
    </GroupScreen>
  );
}

function Faces({ members }: { members: GroupMemberView[] }) {
  return (
    <div aria-hidden="true" className="relative -mt-7 flex -space-x-3.5">
      {members.slice(0, FACES).map((member) => (
        <MemberAvatar key={member.member_id} member={member} className="h-14 w-14 border-[3px] border-surface text-lg" />
      ))}
      {members.length > FACES && (
        <span className="flex h-14 w-14 items-center justify-center rounded-full border-[3px] border-surface bg-divider text-base font-bold tabular-nums text-themed-text">
          +{members.length - FACES}
        </span>
      )}
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="fm-shimmer">
      <div className={`${CARD} overflow-hidden`}>
        <div className="h-20 bg-divider" />
        <div className="flex flex-col gap-3 p-5">
          <div className="h-9 w-2/3 rounded-md bg-divider" />
          <div className="h-5 w-24 rounded-md bg-divider" />
          <div className="h-12 w-40 rounded-[14px] bg-divider" />
        </div>
      </div>
      <div className="mt-7 h-56 rounded-card bg-divider" />
    </div>
  );
}
