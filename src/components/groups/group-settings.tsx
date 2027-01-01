"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { UserPlus } from "lucide-react";
import { postJson } from "@/app/login/auth-client";
import { ButtonLink } from "@/components/ui/button";
import { useClientFlags } from "@/lib/features/client-flags";
import { groupAbilities } from "@/lib/groups/abilities";
import type { GroupDetail } from "@/lib/groups/read";
import { useGroupLoad } from "@/lib/groups/use-group-load";
import { BoardSetting } from "./board-setting";
import { ConfirmAction } from "./confirm-action";
import { CARD, GROUP_HEADING, GroupLoadState, GroupScreen, SECTION_HEADING } from "./group-screen";
import { ManageMembers } from "./manage-members";
import { ArchiveGroup, HandOver, RenameGroup } from "./owner-settings";

type Ending = "left" | "archived";

/** /groups/[id]/settings: your own settings for everyone, and running the group for those who may. */
export function GroupSettings({ groupId }: { groupId: string }) {
  const { load, reload, retry } = useGroupLoad<GroupDetail>(`/api/v1/groups/${groupId}`);
  const [ending, setEnding] = useState<{ how: Ending; name: string } | null>(null);

  if (ending) return <Ended how={ending.how} name={ending.name} />;
  if (load.status !== "ready") {
    return (
      <GroupScreen back={{ href: `/groups/${groupId}` }}>
        <GroupLoadState load={load} retry={retry} what="the group's settings" skeleton={<SettingsSkeleton />} />
      </GroupScreen>
    );
  }
  return (
    <GroupSettingsReady detail={load.data} reload={reload} onEnded={(how) => setEnding({ how, name: load.data.group.name })} />
  );
}

export function GroupSettingsReady({
  detail,
  reload,
  onEnded,
}: {
  detail: GroupDetail;
  reload: () => void;
  onEnded: (how: Ending) => void;
}) {
  const { group } = detail;
  const can = groupAbilities(group);
  const { weeklyBoards } = useClientFlags();
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const status = useRef<HTMLParagraphElement>(null);

  // The control that was used may be gone, so focus goes to the result.
  useEffect(() => {
    if (notice) status.current?.focus();
  }, [notice]);

  function done(text: string) {
    setNotice({ text });
    reload();
  }

  async function leave(): Promise<string | null> {
    const result = await postJson(`/api/v1/groups/${group.id}/leave`, {}, "We couldn't take you out of the group. Please try again.");
    if (!result.ok) return result.error;
    onEnded("left");
    return null;
  }

  return (
    <GroupScreen back={{ href: `/groups/${group.id}` }}>
      <h1 className={GROUP_HEADING}>{can.manageMembers ? "Manage group" : "Your settings"}</h1>
      <p className="m-0 mt-1 text-base text-themed-muted [overflow-wrap:anywhere]">{group.name}</p>
      <p
        ref={status}
        tabIndex={-1}
        role="status"
        className="m-0 mt-4 scroll-mt-24 rounded-2xl bg-juniper-tint px-4 py-3 text-base font-semibold text-juniper-deep outline-none [overflow-wrap:anywhere] empty:hidden"
      >
        {notice?.text}
      </p>

      {can.own && (
        <div className="mt-5">
          <RenameGroup key={group.name} group={group} onDone={done} />
        </div>
      )}

      {can.manageMembers && (
        <Section
          id="members"
          title="Members"
          aside={
            <ButtonLink href={`/groups/${group.id}/invite`} variant="ghost" className="-mr-3 px-3 text-link hover:text-link-dark">
              <UserPlus className="h-5 w-5" aria-hidden="true" />
              Invite links
            </ButtonLink>
          }
        >
          <ManageMembers detail={detail} onDone={done} />
        </Section>
      )}

      {weeklyBoards && (
        <Section id="board" title="Weekly board">
          <BoardSetting groupId={group.id} />
        </Section>
      )}

      {can.own && (
        <Section id="closing" title="Moving on">
          <div className={`${CARD} divide-y divide-divider`}>
            <Choice id="hand-over" title="Hand over the group" text="Make another member the owner. You stay in the group as a moderator.">
              <HandOver detail={detail} onDone={done} />
            </Choice>
            <Choice id="archive" title="Archive the group" text="Close it for everyone when it has run its course.">
              <ArchiveGroup groupId={group.id} onArchived={() => onEnded("archived")} />
            </Choice>
            <Choice
              id="leave"
              title="Leave the group"
              text="You own this group, so it can't be left without someone in charge. Hand it over or archive it above, and then you can leave."
            />
          </div>
        </Section>
      )}

      {can.leave && (
        <Section id="leave" title="Leave the group">
          <div className={`${CARD} flex flex-col p-5`}>
            <ConfirmAction
              label="Leave group"
              question={`Leave ${group.name}?`}
              confirmLabel="Leave"
              busyLabel="Leaving…"
              onConfirm={leave}
              className="sm:self-start"
            >
              {group.status === "active"
                ? "The group stops seeing you, and you stop seeing it. To come back you'll need an invite link."
                : "The group stops seeing you, and you stop seeing it. It's archived, so you can't come back."}
            </ConfirmAction>
          </div>
        </Section>
      )}
    </GroupScreen>
  );
}

function Section({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="mt-7">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 px-1 pb-1">
        <h2 id={`${id}-heading`} className={SECTION_HEADING}>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Choice({ id, title, text, children }: { id: string; title: string; text: string; children?: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-3 p-5">
      <div>
        <h3 id={`${id}-heading`} className="m-0 text-base font-semibold text-themed-text">
          {title}
        </h3>
        <p className="m-0 mt-0.5 max-w-[60ch] text-sm text-themed-muted">{text}</p>
      </div>
      {children}
    </section>
  );
}

/** After leaving or archiving there is no group left to show here. */
function Ended({ how, name }: { how: Ending; name: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <GroupScreen back={{ href: "/groups" }}>
      <h1 ref={heading} tabIndex={-1} className={`${GROUP_HEADING} outline-none`}>
        {how === "left" ? `You've left ${name}` : `${name} is archived`}
      </h1>
      <p className="m-0 mt-2 text-base text-themed-muted">
        {how === "left"
          ? "Its members can no longer see you there."
          : "It's off everyone's list, and nobody new can join."}
      </p>
      <ButtonLink href="/groups" className="mt-5">
        Go to your groups
      </ButtonLink>
    </GroupScreen>
  );
}

function SettingsSkeleton() {
  return (
    <div className="fm-shimmer">
      <div className="h-9 w-52 rounded-md bg-divider" />
      <div className="mt-6 h-28 rounded-card bg-divider" />
      <div className="mt-7 h-64 rounded-card bg-divider" />
    </div>
  );
}
