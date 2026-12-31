"use client";

import { useId, useState } from "react";
import { requestJson } from "@/app/login/auth-client";
import { LoadError } from "@/components/ui/load-error";
import type { BoardVisibility } from "@/lib/groups/board-visibility";
import { useGroupLoad } from "@/lib/groups/use-group-load";
import { cn } from "@/lib/utils/cn";
import { CARD } from "./group-screen";

/** Your own place on this group's board. The text must not promise that nobody will notice. */
export function BoardSetting({ groupId }: { groupId: string }) {
  const path = `/api/v1/groups/${groupId}/board-visibility`;
  const { load, retry } = useGroupLoad<{ board_visibility: BoardVisibility }>(path);
  const [changed, setChanged] = useState<BoardVisibility | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const id = useId();

  if (load.status === "loading") return <div className={`${CARD} fm-shimmer h-32`} aria-hidden="true" />;
  if (load.status !== "ready") {
    return <LoadError message="We couldn't load your board setting." onRetry={retry} className={`${CARD} p-5`} />;
  }
  const shown = (changed ?? load.data.board_visibility) === "shown";

  async function toggle() {
    const wanted: BoardVisibility = shown ? "hidden" : "shown";
    setBusy(true);
    setError("");
    setSaved("");
    const result = await requestJson("PATCH", path, { board_visibility: wanted }, "We couldn't save that. Please try again.");
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setChanged(wanted);
    setSaved(wanted === "shown" ? "Saved. You're on the board." : "Saved. You're off the board.");
  }

  return (
    <div className={`${CARD} p-5`}>
      <button
        type="button"
        role="switch"
        aria-checked={shown}
        aria-describedby={`${id}-help`}
        // Not `disabled`: that would drop keyboard focus while saving.
        aria-disabled={busy || undefined}
        onClick={() => {
          if (!busy) void toggle();
        }}
        className="flex min-h-12 w-full items-center justify-between gap-4 rounded-lg text-left text-base font-semibold text-themed-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-4"
      >
        Show me on this group&apos;s board
        <span
          aria-hidden="true"
          className={cn("flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors", shown ? "bg-juniper" : "bg-themed-muted")}
        >
          <span className={cn("h-6 w-6 rounded-full bg-white shadow transition-transform", shown && "translate-x-5")} />
        </span>
      </button>
      <p id={`${id}-help`} className="m-0 mt-2 max-w-[60ch] text-sm text-themed-muted">
        Turn this off and the weekly board leaves you out. You&apos;re still listed as a member, with your name and
        finished hunts, so people may notice you aren&apos;t on the board. It only affects this group.
      </p>
      <p role="status" className="m-0 mt-2 text-sm font-medium text-juniper empty:hidden">
        {saved}
      </p>
      {error && (
        <p role="alert" className="m-0 mt-2 text-sm font-medium text-error">
          {error}
        </p>
      )}
    </div>
  );
}
