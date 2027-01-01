"use client";

import type { Check } from "@/lib/hunts/workspace/checks";
import type { Conflict } from "@/lib/hunts/workspace/merge";
import type { Problem } from "@/lib/hunts/workspace/plan-save";
import type { Stop } from "@/lib/hunts/workspace/types";
import { cn } from "@/lib/utils/cn";

const ITEM_CLASS =
  "block w-full min-h-11 rounded-xl px-3 py-2.5 text-left text-sm leading-snug text-themed-text";

interface FixListProps {
  stops: readonly Stop[];
  /** Null while the checker is loading. */
  checks: readonly Check[] | null;
  problems: readonly Problem[];
  onGo: (check: Check) => void;
  onGoToProblem: (problem: Problem) => void;
}

export function FixList({ stops, checks, problems, onGo, onGoToProblem }: FixListProps) {
  const where = (stopId: string | null) => {
    const at = stops.findIndex((s) => s.id === stopId);
    return at < 0 ? "The hunt:" : `Stop ${at + 1}:`;
  };
  const open = (checks ?? []).filter((c) => !c.note).length + problems.length;
  return (
    <section aria-labelledby="fix-list-title" className="flex flex-col gap-2.5">
      <h2 id="fix-list-title" tabIndex={-1} className="m-0 text-[15px] font-bold">
        {checks === null ? "Checking your hunt" : open > 0 ? "Before you submit" : "Nothing left to fix"}
      </h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {problems.map((p) => (
          <li key={p.key}>
            <button type="button" onClick={() => onGoToProblem(p)} className={cn(ITEM_CLASS, "border-2 border-brand-dark bg-surface")}>
              <strong>Not saved. {where(p.stopId)}</strong> {p.message}
            </button>
          </li>
        ))}
        {(checks ?? []).map((c) => (
          <li key={c.key}>
            <button type="button" onClick={() => onGo(c)} className={cn(ITEM_CLASS, c.note ? "bg-sky-tint" : "bg-brand-light")}>
              <strong>{c.note ? `Note, ${where(c.stopId).toLowerCase()}` : where(c.stopId)}</strong> {c.text}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const PART_LABELS: Record<string, string> = {
  place: "place", clue: "clue and hints", challenge: "challenge", primer: "primer", title: "title", description: "description",
  audience: "audience", playMode: "way of playing", identityMode: "player names", minutes: "length", clueDelivery: "clue order", navigationHelp: "map help",
};

function describe({ theirs, part }: Conflict): string {
  if (typeof theirs === "string" || typeof theirs === "number") return String(theirs);
  if (!theirs) return "";
  if ("clue" in theirs) return theirs.clue;
  if ("question" in theirs) return theirs.question;
  if ("name" in theirs) return theirs.name;
  return part === "primer" && "text" in theirs ? theirs.text || theirs.title : "";
}

/** Shown when the same part was changed here and somewhere else. Nothing is overwritten until one is chosen. */
export function ConflictList({ stops, conflicts, onResolve }: { stops: readonly Stop[]; conflicts: readonly Conflict[]; onResolve: (key: string, keep: "mine" | "theirs") => void }) {
  if (conflicts.length === 0) return null;
  return (
    <section role="alert" aria-label="Changed in two places" className="flex flex-col gap-3 border-b border-themed-border bg-brand-light px-5 py-4">
      {conflicts.map((c) => {
        const at = stops.findIndex((s) => s.id === c.stopId);
        const label = `${at < 0 ? "The hunt's" : `Stop ${at + 1}'s`} ${PART_LABELS[c.part]}`;
        const theirs = describe(c);
        return (
          <div key={c.key} className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="m-0 min-w-0 flex-1 basis-72 text-[15px]">
              <strong>{label} also changed somewhere else.</strong>{" "}
              Your version is on screen and isn&apos;t saved yet.
              {theirs && <span className="mt-1 line-clamp-3 block text-sm">Theirs: &ldquo;{theirs}&rdquo;</span>}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onResolve(c.key, "mine")} className="min-h-11 rounded-xl bg-ink px-4 text-sm font-semibold text-white">Keep mine</button>
              <button type="button" onClick={() => onResolve(c.key, "theirs")} className="min-h-11 rounded-xl border border-ink bg-surface px-4 text-sm font-semibold text-themed-text">Use theirs</button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
