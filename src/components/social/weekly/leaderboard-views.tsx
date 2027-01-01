"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FilterChip } from "@/components/ui/chip";
import { WeekBoardPanel, type BoardChoice } from "./week-board";

export interface GroupOption {
  id: string;
  name: string;
}

type View = "week" | "all-time";

const VIEWS: readonly { id: View; label: string }[] = [
  { id: "week", label: "This week" },
  { id: "all-time", label: "All time" },
];

interface Option {
  key: string;
  title: string;
  choice: BoardChoice;
}

function optionsFor(groups: readonly GroupOption[]): Option[] {
  return [
    ...groups.map((g): Option => ({ key: g.id, title: g.name, choice: { kind: "group", id: g.id } })),
    { key: "friends", title: "Friends", choice: { kind: "friends" } },
    { key: "everyone", title: "Everyone", choice: { kind: "everyone" } },
  ];
}

/**
 * The leaderboard page with weekly boards switched on: this week, or the
 * all-time board passed in as `children`, which loads only when it is chosen.
 * Opens on the first group, else on friends. The choice is kept in the address.
 */
export function LeaderboardViews({
  groups,
  initialView,
  initialBoard,
  children,
}: {
  groups: readonly GroupOption[];
  initialView: View;
  /** A group id, "friends" or "everyone". Anything else is ignored. */
  initialBoard: string | null;
  children: ReactNode;
}) {
  const options = optionsFor(groups);
  const [view, setView] = useState<View>(initialView);
  const [boardKey, setBoardKey] = useState(initialBoard);
  const selected = options.find((o) => o.key === boardKey) ?? options[0];

  // The row of boards scrolls sideways: keep the chosen one in view.
  const boardsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = boardsRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && chip) row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  }, [selected.key, view]);

  function show(nextView: View, nextBoard: string) {
    setView(nextView);
    setBoardKey(nextBoard);
    const query = nextView === "all-time" ? "view=all-time" : `board=${nextBoard}`;
    window.history.replaceState(null, "", `/leaderboard?${query}`);
  }

  return (
    <>
      <div role="group" aria-label="Time period" className="mb-4 flex rounded-xl border border-themed-border bg-surface p-1">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={view === v.id}
            onClick={() => show(v.id, selected.key)}
            className={`min-h-11 flex-1 rounded-lg px-4 text-base font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none ${
              view === v.id ? "bg-ink text-white" : "text-themed-text hover:bg-themed-bg"
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>
      {view === "all-time" ? (
        children
      ) : (
        <>
          <div ref={boardsRef} role="group" aria-label="Board" className="fm-no-scrollbar relative -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 py-1">
            {options.map((o) => (
              <FilterChip key={o.key} selected={o.key === selected.key} onToggle={() => show("week", o.key)}>
                <span className="max-w-40 truncate">{o.title}</span>
              </FilterChip>
            ))}
          </div>
          <WeekBoardPanel key={selected.key} choice={selected.choice} title={selected.title} />
        </>
      )}
    </>
  );
}
