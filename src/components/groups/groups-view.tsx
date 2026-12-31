"use client";

import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { countOf, ROLE_LABEL } from "@/lib/groups/abilities";
import type { GroupSummary } from "@/lib/groups/read";
import { useGroupLoad } from "@/lib/groups/use-group-load";
import { GroupMark } from "./group-mark";
import { CARD, GROUP_HEADING, GroupLoadState, GroupScreen } from "./group-screen";
import { OpenInvite } from "./open-invite";

/** /groups: the groups you're in, or the way into a first one. */
export function GroupsView() {
  const { load, retry } = useGroupLoad<{ groups: GroupSummary[] }>("/api/v1/groups");
  const back = { href: "/dashboard/profile" };
  if (load.status !== "ready") {
    return (
      <GroupScreen back={back}>
        <GroupLoadState load={load} retry={retry} what="your groups" skeleton={<ListSkeleton />} />
      </GroupScreen>
    );
  }
  const { groups } = load.data;
  return <GroupScreen back={back}>{groups.length === 0 ? <NoGroups /> : <GroupList groups={groups} />}</GroupScreen>;
}

function GroupList({ groups }: { groups: GroupSummary[] }) {
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className={GROUP_HEADING}>Your groups</h1>
          <p className="m-0 mt-1 text-base text-themed-muted">The people you play with, hunt after hunt.</p>
        </div>
        <ButtonLink href="/groups/new">
          <Plus className="h-5 w-5" aria-hidden="true" />
          New group
        </ButtonLink>
      </header>
      <ul className="fm-stagger m-0 mt-5 flex list-none flex-col gap-3 p-0">
        {groups.map((group) => (
          <li key={group.id}>
            <Link
              href={`/groups/${group.id}`}
              className={`${CARD} flex items-center gap-4 p-3 pr-4 text-themed-text no-underline transition-colors duration-150 hover:border-themed-text/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2`}
            >
              <GroupMark id={group.id} name={group.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-[family-name:var(--font-display)] text-xl font-semibold leading-tight [overflow-wrap:anywhere]">
                  {group.name}
                </span>
                <span className="mt-0.5 text-sm tabular-nums text-themed-muted">
                  {countOf(group.member_count, "member")}
                  {group.your_role !== "member" && ` · ${ROLE_LABEL[group.your_role]}`}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-themed-muted" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-7 border-t border-themed-border pt-5">
        <OpenInvite />
      </div>
    </>
  );
}

function NoGroups() {
  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="fm-cover-juniper h-24" aria-hidden="true" />
      <div className="p-5">
        <h1 className={GROUP_HEADING}>Bring your people along</h1>
        <p className="m-0 mt-2 max-w-[52ch] text-base text-themed-muted">
          A group keeps your friends or club together from one hunt to the next. Name it, send the link, and
          you&apos;re off.
        </p>
        <ButtonLink href="/groups/new" size="lg" className="mt-5 w-full sm:w-auto">
          <Plus className="h-5 w-5" aria-hidden="true" />
          Create a group
        </ButtonLink>
      </div>
      <div className="border-t border-divider p-5">
        <OpenInvite />
      </div>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="fm-shimmer">
      <div className="h-9 w-48 rounded-md bg-divider" />
      <div className="mt-6 flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${CARD} flex items-center gap-4 p-3`}>
            <div className="h-14 w-14 rounded-2xl bg-divider" />
            <div className="flex flex-1 flex-col gap-2">
              <div className="h-5 w-1/2 rounded-md bg-divider" />
              <div className="h-4 w-1/4 rounded-md bg-divider" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
