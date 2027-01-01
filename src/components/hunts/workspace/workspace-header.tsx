"use client";

import Link from "next/link";
import { Keyboard, Undo2 } from "lucide-react";
import { walkPath } from "@/lib/hunts/workspace/defaults";
import type { SaveState } from "@/lib/hunts/workspace/store";
import { cn } from "@/lib/utils/cn";
import { fieldId, OUTLINE_BUTTON_CLASS } from "./fields";

/** Said only when true: "saved" means the server has confirmed everything on screen. */
export function saveLabel(save: SaveState): string {
  switch (save.kind) {
    case "saved":
      return "All changes saved";
    case "pending":
    case "saving":
      return "Saving…";
    case "blocked":
      return "Some changes aren't saved";
    case "failed":
    case "locked":
      return "Not saved";
  }
}

interface WorkspaceHeaderProps {
  huntId: string;
  title: string;
  save: SaveState;
  canUndo: boolean;
  settingsOpen: boolean;
  previewing: boolean;
  canPreview: boolean;
  /** Null while the checker is loading. */
  toFix: number | null;
  /** How many stops still need someone to stand at them. Null while unknown, or when this hunt doesn't need it. */
  toWalk: number | null;
  onTitle: (title: string) => void;
  onUndo: () => void;
  onToggleSettings: () => void;
  onTogglePreview: () => void;
  onShowShortcuts: () => void;
  onWriteWithAi: () => void;
  onShowFixes: () => void;
}

export function WorkspaceHeader(props: WorkspaceHeaderProps) {
  const { huntId, title, save, canUndo, settingsOpen, previewing, canPreview, toFix, toWalk } = props;
  const { onTitle, onUndo, onToggleSettings, onTogglePreview, onShowShortcuts, onShowFixes, onWriteWithAi } = props;
  const trouble = save.kind === "blocked" || save.kind === "failed" || save.kind === "locked";
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-themed-border bg-surface px-4 py-3 lg:px-5">
      <Link href="/dashboard/hunts" className="inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-semibold text-brand-dark no-underline hover:underline">
        My hunts
      </Link>
      <Link href={`/dashboard/hunts/${huntId}`} className="inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-semibold text-brand-dark no-underline hover:underline">
        Hunt page
      </Link>
      <h1 className="sr-only">Hunt builder</h1>
      <div className="order-first min-w-0 basis-full md:order-none md:flex-1 md:basis-56">
        <label htmlFor={fieldId("title")} className="sr-only">Hunt title</label>
        <input
          id={fieldId("title")}
          value={title}
          autoComplete="off"
          onChange={(e) => onTitle(e.target.value)}
          className="min-h-11 w-full rounded-xl border border-transparent bg-transparent px-2 font-[family-name:var(--font-display)] text-2xl font-semibold text-themed-text hover:border-themed-border focus-visible:border-link"
        />
      </div>
      <span className={cn("ml-auto text-sm md:ml-0", trouble ? "font-semibold text-brand-dark" : "text-themed-muted")}>{saveLabel(save)}</span>
      <div className="flex flex-1 basis-full flex-wrap gap-2 md:flex-none md:basis-auto">
        {/* Only where there is something better than a finger: a phone has no keys to press. */}
        <button type="button" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" aria-keyshortcuts="?" onClick={onShowShortcuts} className={cn(OUTLINE_BUTTON_CLASS, "hidden w-11 px-0 any-pointer-fine:inline-flex")}>
          <Keyboard className="h-5 w-5" aria-hidden="true" />
        </button>
        <button type="button" aria-keyshortcuts="Control+Z Meta+Z" onClick={onUndo} disabled={!canUndo} className={OUTLINE_BUTTON_CLASS}>
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          Undo
        </button>
        <button type="button" aria-expanded={settingsOpen} aria-controls="workspace-settings" onClick={onToggleSettings} className={OUTLINE_BUTTON_CLASS}>
          Settings
        </button>
        <button type="button" onClick={onWriteWithAi} className={OUTLINE_BUTTON_CLASS}>Write with AI</button>
        <button
          type="button"
          aria-keyshortcuts="P"
          onClick={onTogglePreview}
          disabled={!canPreview}
          className={cn(OUTLINE_BUTTON_CLASS, previewing && "border-ink bg-ink text-white hover:bg-ink-raised")}
        >
          {previewing ? "Back to editing" : "Preview"}
        </button>
        {/* The button to its right says it once it is the next thing to do. */}
        {(toFix !== 0 || !toWalk) && (
          <Link href={walkPath(huntId)} className={cn(OUTLINE_BUTTON_CLASS, "no-underline")}>Walk it</Link>
        )}
        {toFix ? (
          <button type="button" onClick={onShowFixes} className={cn(OUTLINE_BUTTON_CLASS, "flex-1 bg-themed-border md:flex-none")}>
            {toFix === 1 ? "1 thing to fix" : `${toFix} things to fix`}
          </button>
        ) : toWalk ? (
          <Link href={walkPath(huntId)} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white no-underline hover:bg-ink-raised md:flex-none">
            {toWalk === 1 ? "Walk it: 1 stop left" : `Walk it: ${toWalk} stops left`}
          </Link>
        ) : (
          // Submitting stays on the hunt page, with its safety checklist.
          <Link href={`/dashboard/hunts/${huntId}`} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white no-underline hover:bg-ink-raised md:flex-none">
            Review and submit
          </Link>
        )}
      </div>
    </header>
  );
}
