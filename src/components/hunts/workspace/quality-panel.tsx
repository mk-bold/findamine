"use client";

import { useId } from "react";
import type { Quality, QualityKind, QualityLevel, Suggestion } from "@/lib/hunts/workspace/suggestions";
import type { Stop } from "@/lib/hunts/workspace/types";
import { cn } from "@/lib/utils/cn";

const LEVEL_TEXT: Record<QualityKind, Record<QualityLevel, string>> = {
  playability: { waiting: "Add a couple of stops first", good: "Should play well", fair: "A few rough spots", poor: "Needs some work" },
  personality: { waiting: "Write a couple of clues first", good: "No flat writing found", fair: "A few flat spots", poor: "Flat in several places" },
};
const KINDS: ReadonlyArray<{ kind: QualityKind; label: string; about: string }> = [
  { kind: "playability", label: "Playability", about: "The walk, the length, the hints and the mix of challenges." },
  { kind: "personality", label: "Personality", about: "This only catches flat writing. Whether the hunt is any good is for you and your players to say." },
];
const DOT: Record<QualityLevel, string> = { waiting: "bg-themed-border", good: "bg-juniper", fair: "bg-[#B7791F]", poor: "bg-brand" };

interface QualityPanelProps {
  stops: readonly Stop[];
  /** Null while the checker is loading, or for a hunt it can't read. */
  quality: Quality | null;
  onGo: (suggestion: Suggestion) => void;
}

/** Advice beside the to-fix list. It never counts as something to fix, so it can't hold up submitting. */
export function QualityPanel({ stops, quality, onGo }: QualityPanelProps) {
  const titleId = useId();
  if (!quality) return null;
  const where = ({ stopId }: Suggestion) => {
    const at = stops.findIndex((s) => s.id === stopId);
    return at < 0 ? "The hunt:" : `Stop ${at + 1}:`;
  };
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <h2 id={titleId} className="m-0 text-[15px] font-bold">How it&apos;s shaping up</h2>
      <dl className="m-0 flex flex-col gap-3">
        {KINDS.map(({ kind, label, about }) => {
          const { level } = quality[kind];
          return (
            <div key={kind}>
              <dt className="text-[13px] font-semibold text-themed-muted">{label}</dt>
              <dd className="m-0 flex items-center gap-2 text-[15px] font-semibold">
                <span aria-hidden="true" className={cn("h-2.5 w-2.5 shrink-0 rounded-full", DOT[level])} />
                {LEVEL_TEXT[kind][level]}
              </dd>
              <dd className="m-0 mt-0.5 text-[13px] leading-snug text-themed-muted">{about}</dd>
            </div>
          );
        })}
      </dl>
      {quality.suggestions.length > 0 && (
        <>
          <h3 className="m-0 text-[13px] font-semibold text-themed-muted">Ideas, if you want them</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {quality.suggestions.map((s) => (
              <li key={s.key}>
                <button type="button" onClick={() => onGo(s)} className="block min-h-11 w-full rounded-xl bg-sky-tint px-3 py-2.5 text-left text-sm leading-snug text-themed-text">
                  <strong>{where(s)}</strong> {s.text}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
