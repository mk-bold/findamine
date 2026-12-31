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
import { MemberAvatar, MemberIdentity } from "./member-identity";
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
  const [thanked, setThanked] = useState(false);
  const notice = useRef<HTMLParagraphElement>(null);
  const members = sortMembers(detail.members);
  const can = groupAbilities(group);
  const open = group.status === "active";
  const message = thanked ? "Thanks. That's saved." : justJoined ? `You're in. Welcome to ${group.name}.` : "";

  // Whatever was pressed to get here is gone, so take the reader to the news.
  useEffect(() => {
    if (message) notice.current?.focus();
  }, [message]);

  return (
    <GroupScreen back={{ href: "/groups" }}>
      {message && (
        <p
          ref={notice}
          tabIndex={-1}
          className="m-0 mb-4 rounded-2xl bg-juniper-tint px-4 py-3 text-base font-semibold text-juniper-deep outline-none [overflow-wrap:anywhere]"
        >
          {message}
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
            setThanked(true);
            reload();
          }}
        />
      )}

      {open && <GroupBoardSlot groupId={group.id} />}
      {open && <GroupHuntSlot groupId={group.id} />}

      <section aria-labelledby="group-members" className="mt-7">
        <h2 id="group-members" className={`${SECTION_HEADING} px-1 pb-3`}>
          Members
        </h2>
        <ul className={`${CARD} m-0 list-none overflow-hidden p-0`}>
          {members.map((member) => (
            <li key={member.user_id} className="flex items-center gap-3 border-t border-divider px-4 py-3.5 first:border-t-0">
              <MemberIdentity
                member={member}
                // The API sends null when there is nothing to show; say nothing then.
                detail={member.finished_hunts === null ? null : `${countOf(member.finished_hunts, "hunt")} finished`}
              />
            </li>
          ))}
        </ul>
        {members.length === 1 && can.invite && (
          <p className="m-0 mt-3 px-1 text-base text-themed-muted">It&apos;s just you here right now. Send an invite link to get your people in.</p>
        )}
      </section>
    </GroupScreen>
  );
}

function Faces({ members }: { members: GroupMemberView[] }) {
  return (
    <div aria-hidden="true" className="relative -mt-7 flex -space-x-3.5">
      {members.slice(0, FACES).map((member) => (
        <MemberAvatar key={member.user_id} member={member} className="h-14 w-14 border-[3px] border-surface text-lg" />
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
