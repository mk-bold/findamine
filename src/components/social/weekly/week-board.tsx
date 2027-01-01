"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Award, CalendarDays, Clock, Flag, Users } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { finishLine, standingLine, timeLeft, weekEnds } from "@/lib/social/weekly-copy";
import type { WeekBoard, WeekEntry, WeekStandings } from "@/lib/social/weekly-boards";
import { InviteToGroup } from "./invite-to-group";
import { useWeekBoard } from "./use-week-board";
import { WeekRow } from "./week-rows";

export type BoardChoice = { kind: "friends" | "everyone" } | { kind: "group"; id: string };

export interface WeekBoardViewProps {
  board: WeekBoard;
  choice: BoardChoice;
  title: string;
  /** When the board was fetched, for the time left. */
  loadedAt: number;
  /** Only the first few rows and no last week, for the group page. */
  compact?: boolean;
}

const COMPACT_ROWS = 5;
const LAST_WEEK_ROWS = 3;
const HEADING = "font-[family-name:var(--font-display)] font-semibold text-themed-text";
const TEXT_LINK =
  "inline-flex min-h-11 items-center text-sm font-semibold text-link hover:text-link-dark hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

/**
 * The first `limit` rows, then the viewer's own if they are further down.
 * Someone hidden gets no row: below people they are ahead of it would only
 * confuse, and the summary has their place.
 */
function rowsToShow({ entries, me }: WeekStandings, limit: number, hidden: boolean): { shown: WeekEntry[]; own: WeekEntry | null } {
  const shown = entries.slice(0, limit);
  if (!me || hidden || shown.some((e) => e.is_you)) return { shown, own: null };
  return { shown, own: { user_id: null, display_name: null, avatar_url: null, rank: me.rank, xp: me.score, is_you: true } };
}

function Rows({ standings, limit, hidden, label }: { standings: WeekStandings; limit: number; hidden: boolean; label: string }) {
  const { shown, own } = rowsToShow(standings, limit, hidden);
  return (
    <ol aria-label={label} className="divide-y divide-themed-border">
      {shown.map((entry, i) => (
        <WeekRow key={entry.user_id ?? `row-${i}`} entry={entry} />
      ))}
      {own && <WeekRow entry={own} />}
    </ol>
  );
}

function Quiet({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-juniper-tint text-juniper" aria-hidden="true">
        {icon}
      </span>
      <p className={`${HEADING} text-balance text-base`}>{title}</p>
      <p className="max-w-sm text-pretty text-base text-themed-muted">{children}</p>
      {action && <div className="mt-2 max-w-full">{action}</div>}
    </div>
  );
}

const FindHunt = () => <ButtonLink href="/browse">Find a hunt</ButtonLink>;

/**
 * What to say when nobody else is on the board. It must be true whether people
 * didn't play or don't share their score, and must not hint at which.
 */
function QuietState({ board, choice, compact }: Pick<WeekBoardViewProps, "board" | "choice" | "compact">) {
  const played = board.me !== null;
  if (choice.kind === "group") {
    // The group page has its own invite button.
    const invite = !compact && board.group?.can_invite && <InviteToGroup groupId={choice.id} variant={played ? "primary" : "secondary"} />;
    if (board.group?.just_you) {
      return (
        <Quiet
          icon={<Users className="h-6 w-6" />}
          title="It's just you in here so far"
          action={<div className="flex flex-wrap justify-center gap-3">{!played && <FindHunt />}{invite}</div>}
        >
          Invite someone and see who earns more by Monday.
        </Quiet>
      );
    }
    if (board.your_row_hidden) {
      return (
        <Quiet icon={<Flag className="h-6 w-6" />} title="No scores on the board yet">
          They show up here as people play.
        </Quiet>
      );
    }
    return (
      <Quiet
        icon={<Flag className="h-6 w-6" />}
        title={played ? "You're the only one on the board so far" : "No scores on the board yet"}
        action={played ? invite : <FindHunt />}
      >
        {played ? "There's still time for the others to catch up." : "Finish a stop in any hunt to put your name on it."}
      </Quiet>
    );
  }
  if (choice.kind === "friends") {
    return (
      <Quiet
        icon={<Users className="h-6 w-6" />}
        title={played ? "Nobody else is here yet this week" : "Nobody is here yet this week"}
        action={<ButtonLink href="/dashboard/social" variant="secondary">Find friends</ButtonLink>}
      >
        Friends and players you follow show up once they&apos;ve played, if they share their score with you.
      </Quiet>
    );
  }
  return (
    <Quiet
      icon={<Flag className="h-6 w-6" />}
      title={played ? "Nobody else to show yet this week" : "Nobody to show yet this week"}
      action={played ? undefined : <FindHunt />}
    >
      Scores are private unless a player chooses to share them, so this board can be short. Groups and friends are where
      the race is.
    </Quiet>
  );
}

function Summary({ board }: { board: WeekBoard }) {
  const line = standingLine(board);
  if (!board.me) {
    return board.entries.length === 0 ? null : (
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-themed-border bg-brand-light/40 px-4 py-2">
        <p className="text-base text-themed-text">You have no XP this week yet.</p>
        <Link href="/browse" className={TEXT_LINK}>
          Find a hunt
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-4 border-b border-themed-border bg-brand-light/40 px-4 py-3">
      {line && (
        <p className="font-[family-name:var(--font-display)] text-3xl font-bold tabular-nums text-brand-dark">
          <span className="sr-only">Your rank: </span>#{board.me.rank}
        </p>
      )}
      <div className="min-w-0">
        <p className={`${HEADING} text-lg tabular-nums`}>{board.me.score} XP this week</p>
        {line && <p className="text-base text-themed-text [overflow-wrap:anywhere]">{line}</p>}
      </div>
    </div>
  );
}

function LastWeek({ lastWeek, hidden }: { lastWeek: NonNullable<NonNullable<WeekBoard["group"]>["last_week"]>; hidden: boolean }) {
  const alone = lastWeek.entries.every((e) => e.is_you);
  const { me } = lastWeek;
  return (
    <section aria-labelledby="last-week" className="border-t border-themed-border bg-themed-bg/60">
      <h3 id="last-week" className={`${HEADING} flex items-center gap-2 px-4 pt-4 text-base`}>
        <CalendarDays className="h-4 w-4 text-themed-muted" aria-hidden="true" />
        Last week&apos;s results
      </h3>
      {me && (
        <p className="px-4 pt-1 text-base text-themed-text">
          {finishLine(lastWeek)}.
        </p>
      )}
      {me?.rank === 1 && !alone && !hidden && (
        <Link href="/dashboard/badges" className={`${TEXT_LINK} mx-4 gap-1.5`}>
          <Award className="h-4 w-4" aria-hidden="true" />
          See your badges
        </Link>
      )}
      <div className="pt-2">
        {!alone && <Rows standings={lastWeek} limit={LAST_WEEK_ROWS} hidden={hidden} label="Last week's results" />}
      </div>
    </section>
  );
}

/** A loaded board. */
export function WeekBoardView({ board, choice, title, loadedAt, compact = false }: WeekBoardViewProps) {
  const alone = board.entries.every((e) => e.is_you);
  const hiddenInGroup = choice.kind === "group" && board.your_row_hidden;
  const lastWeek = compact ? null : board.group?.last_week;
  const limit = compact ? COMPACT_ROWS : Infinity;
  return (
    <section
      aria-label={`${title}, this week`}
      className="overflow-hidden rounded-xl border border-themed-border bg-surface shadow-[var(--shadow-card)]"
    >
      <header className="border-b border-themed-border px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h2 className={`${HEADING} min-w-0 text-lg [overflow-wrap:anywhere]`}>{title}</h2>
          <p className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-themed-text">
            <Clock className="h-4 w-4 text-themed-muted" aria-hidden="true" />
            {timeLeft(board.week.ends_at, loadedAt)}
          </p>
        </div>
        <p className="mt-0.5 text-sm text-themed-muted">{weekEnds(board.week.ends_at)}</p>
      </header>
      <Summary board={board} />
      {!alone && (
        <Rows standings={board} limit={limit} hidden={hiddenInGroup} label={`${title}, this week`} />
      )}
      {alone && <QuietState board={board} choice={choice} compact={compact} />}
      {hiddenInGroup && (
        <p className="border-t border-themed-border px-4 py-3 text-sm text-themed-muted">
          You&apos;re hidden from this group&apos;s board, so only you see your place on it.
        </p>
      )}
      {choice.kind === "everyone" && board.your_row_hidden && board.me && (
        <p className="border-t border-themed-border px-4 py-3 text-sm text-themed-muted">
          You don&apos;t share your score with everyone, so most players don&apos;t see you on this board.
        </p>
      )}
      {compact && choice.kind === "group" && !alone && (
        <div className="border-t border-themed-border px-4">
          <Link href={`/leaderboard?board=${choice.id}`} className={TEXT_LINK}>
            See the full board
          </Link>
        </div>
      )}
      {lastWeek && <LastWeek lastWeek={lastWeek} hidden={hiddenInGroup} />}
    </section>
  );
}

function BoardSkeleton() {
  return (
    <div role="status" className="space-y-3 rounded-xl border border-themed-border bg-surface p-4">
      <span className="sr-only">Loading this week&apos;s board</span>
      {[...Array(5)].map((_, i) => (
        <div key={i} aria-hidden="true" className="fm-shimmer flex items-center gap-3">
          <div className="h-9 w-9 rounded-full bg-divider" />
          <div className="h-4 flex-1 rounded-lg bg-divider" />
          <div className="h-4 w-14 rounded-lg bg-divider" />
        </div>
      ))}
    </div>
  );
}

/** Loads one weekly board and keeps it up to date. */
export function WeekBoardPanel({ choice, title, compact = false }: Pick<WeekBoardViewProps, "choice" | "title" | "compact">) {
  const { state, retry } = useWeekBoard(choice.kind === "group" ? `group_id=${choice.id}` : `board=${choice.kind}`);
  switch (state.status) {
    case "loading":
      return <BoardSkeleton />;
    case "failed":
      return (
        <LoadError
          className="rounded-xl border border-themed-border bg-surface p-6"
          message="We couldn't load this week's board. Check your connection and try again."
          onRetry={retry}
        />
      );
    case "unavailable":
      return compact ? null : (
        <p className="rounded-xl border border-themed-border bg-surface p-6 text-base text-themed-text">
          This board isn&apos;t available to you any more.
        </p>
      );
    case "ready":
      return <WeekBoardView board={state.board} choice={choice} title={title} loadedAt={state.loadedAt} compact={compact} />;
  }
}

/**
 * This week's top of one group's board, for the group's own page. Draws nothing
 * while weekly boards are switched off or when the viewer can't use them.
 */
export function GroupWeekBoard({ groupId, title = "This week" }: { groupId: string; title?: string }) {
  return <WeekBoardPanel choice={{ kind: "group", id: groupId }} title={title} compact />;
}
