"use client";

import Link from "next/link";
import { Undo2 } from "lucide-react";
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
  /** Null while the checker is loading. */
  toFix: number | null;
  onTitle: (title: string) => void;
  onUndo: () => void;
  onToggleSettings: () => void;
  onShowFixes: () => void;
}

export function WorkspaceHeader({ huntId, title, save, canUndo, settingsOpen, toFix, onTitle, onUndo, onToggleSettings, onShowFixes }: WorkspaceHeaderProps) {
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
        <button type="button" onClick={onUndo} disabled={!canUndo} className={OUTLINE_BUTTON_CLASS}>
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          Undo
        </button>
        <button type="button" aria-expanded={settingsOpen} aria-controls="workspace-settings" onClick={onToggleSettings} className={OUTLINE_BUTTON_CLASS}>
          Settings
        </button>
        {/* Preview (B4) goes here. */}
        {toFix ? (
          <button type="button" onClick={onShowFixes} className={cn(OUTLINE_BUTTON_CLASS, "flex-1 bg-themed-border md:flex-none")}>
            {toFix === 1 ? "1 thing to fix" : `${toFix} things to fix`}
          </button>
        ) : (
          // Submitting stays on the hunt page, with its safety checklist. The phone walk (B5) will come before it.
          <Link href={`/dashboard/hunts/${huntId}`} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white no-underline hover:bg-ink-raised md:flex-none">
            Review and submit
          </Link>
        )}
      </div>
    </header>
  );
}
