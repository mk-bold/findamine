import Link from "next/link";
import { Medal } from "lucide-react";
import { entryName } from "@/lib/social/weekly-copy";
import type { WeekEntry } from "@/lib/social/weekly-boards";

const MEDAL_TINTS = ["text-amber-500", "text-slate-400", "text-orange-700"];

/** One player. Same look as the rows of the all-time board (components/social/leaderboard.tsx). */
export function WeekRow({ entry }: { entry: WeekEntry }) {
  const name = entry.is_you ? entry.display_name || "You" : entryName(entry);
  const label = "min-w-0 max-w-full truncate font-[family-name:var(--font-display)] text-base font-semibold text-themed-text";
  return (
    <li
      className={`flex min-h-14 items-center gap-3 px-4 py-2.5 ${
        entry.is_you ? "bg-brand-light/40 ring-1 ring-inset ring-brand/40" : ""
      }`}
    >
      <div className="w-7 shrink-0 text-center">
        {entry.rank <= 3 ? (
          <>
            <Medal className={`mx-auto h-6 w-6 ${MEDAL_TINTS[entry.rank - 1]}`} aria-hidden="true" />
            <span className="sr-only">Rank {entry.rank}</span>
          </>
        ) : (
          <span className="font-[family-name:var(--font-display)] text-base font-bold tabular-nums text-themed-muted">
            <span className="sr-only">Rank </span>
            {entry.rank}
          </span>
        )}
      </div>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary/10" aria-hidden="true">
        <span className="font-[family-name:var(--font-display)] text-sm font-bold text-secondary">
          {[...name][0].toUpperCase()}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          {entry.user_id && !entry.is_you ? (
            <Link
              href={`/profile/${entry.user_id}`}
              className={`${label} underline-offset-2 hover:text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
            >
              {name}
            </Link>
          ) : (
            <span className={label}>{name}</span>
          )}
          {entry.is_you && name !== "You" && (
            <span className="shrink-0 rounded-full bg-brand-dark px-2 py-0.5 text-xs font-bold text-white">You</span>
          )}
        </p>
      </div>
      <p className="shrink-0 text-right">
        <span className="font-[family-name:var(--font-display)] text-lg font-bold tabular-nums text-themed-text">
          {entry.xp}
        </span>
        <span className="ml-1 text-xs text-themed-muted">XP</span>
      </p>
    </li>
  );
}
