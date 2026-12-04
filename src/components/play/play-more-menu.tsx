"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, MessageSquare, MoreHorizontal, Phone, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { feedbackHref } from "@/lib/feedback/app-feedback";
import { IconButton } from "@/components/ui/icon-button";
import { ReportProblem } from "@/components/play/report-problem";
import { HttpError, postJsonStrict } from "@/lib/play/play-api";
import { cn } from "@/lib/utils/cn";
import { STOP_SAFETY_CATEGORIES, STOP_SAFETY_LABELS, type StopSafetyCategory } from "@/lib/safety/stop-reports";

interface PlayMoreMenuProps {
  /** Go back one stop; null on the first stop (shown disabled, as before). */
  onPrevious: (() => void) | null;
  /** The stop to report, or the hunt when there is no stop. */
  reportTargetId: string;
  /** The hunt being played. Defaults to the one in the /play/<huntId> address. */
  huntId?: string;
  /**
   * Called after the current stop was skipped as unsafe, to move the play
   * screen on. Without it the page reloads, which lands on the next stop (or
   * finishes the hunt when that was the last one).
   */
  onSkipped?: () => void;
}

type SkipState = "closed" | "confirm" | "sending" | "done";

const rowClass =
  "flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-base font-semibold transition-colors hover:bg-themed-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand";

/** The hunt id from the play page's address, when there is one. */
function huntIdFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/\/play\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * HUD overflow ("More"): Previous stop, "This stop isn't safe or I can't get
 * in" (skip it, plan 8.6), Report a problem and the emergency line, reachable
 * at every step like they were on the old play page. A disclosure panel, not
 * an ARIA menu, because it holds inline forms. Focus moves into the panel on
 * open; Escape or a tap outside closes it and returns focus.
 */
export function PlayMoreMenu({ onPrevious, reportTargetId, huntId, onSkipped }: PlayMoreMenuProps) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [skip, setSkip] = useState<SkipState>("closed");
  const [skipCategory, setSkipCategory] = useState<StopSafetyCategory | null>(null);
  const [skipNote, setSkipNote] = useState("");
  const [skipError, setSkipError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const reasonLabelId = useId();
  const noteId = useId();

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus();

    const close = (returnFocus: boolean) => {
      setOpen(false);
      if (returnFocus) triggerRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  function goPrevious() {
    if (!onPrevious) return;
    setOpen(false);
    onPrevious();
  }

  // Only read while the panel is open, which only happens in the browser.
  const playHuntId = open ? (huntId ?? huntIdFromLocation()) : null;
  // The report target falls back to the hunt when there is no current stop.
  const onStop = !!playHuntId && reportTargetId !== playHuntId;

  function cancelSkip() {
    setSkip("closed");
    setSkipCategory(null);
    setSkipNote("");
    setSkipError(null);
  }

  async function confirmSkip() {
    if (!playHuntId || !skipCategory) return;
    setSkip("sending");
    setSkipError(null);
    try {
      await postJsonStrict(`/api/v1/play/${encodeURIComponent(playHuntId)}/skip-unsafe`, {
        find_id: reportTargetId,
        category: skipCategory,
        comment: skipNote.trim() || undefined,
      });
      setSkip("done");
      if (onSkipped) {
        setOpen(false);
        onSkipped();
      } else {
        window.location.reload();
      }
    } catch (err) {
      setSkip("confirm");
      setSkipError(
        err instanceof HttpError ? err.message : "We couldn't skip this stop. Check your connection and try again."
      );
    }
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <IconButton
        ref={triggerRef}
        label="More options"
        tone="floating"
        size="lg"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="bg-white text-ink"
      >
        <MoreHorizontal className="h-[22px] w-[22px]" strokeWidth={2.4} aria-hidden="true" />
      </IconButton>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label="More options"
          className="absolute right-0 top-full z-10 mt-2 flex max-h-[calc(100dvh-120px)] w-[min(320px,calc(100vw-32px))] flex-col gap-1 overflow-y-auto rounded-2xl border border-themed-border bg-white p-2 text-ink shadow-raised"
        >
          <button
            type="button"
            onClick={goPrevious}
            disabled={!onPrevious}
            className={cn(rowClass, "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent")}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            Previous stop
          </button>

          {onStop && skip === "closed" && (
            <button type="button" onClick={() => setSkip("confirm")} aria-expanded={false} className={rowClass}>
              <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
              This stop isn&apos;t safe or I can&apos;t get in
            </button>
          )}

          {onStop && (skip === "confirm" || skip === "sending") && (
            <div className="rounded-xl border border-themed-border bg-themed-bg p-3">
              <p className="text-base font-bold">We&apos;ll skip this stop and tell our team. You won&apos;t get points for it.</p>
              <p className="mt-2 text-base" id={reasonLabelId}>
                What&apos;s wrong?
              </p>
              <div className="mt-1 flex flex-wrap gap-2" role="group" aria-labelledby={reasonLabelId}>
                {STOP_SAFETY_CATEGORIES.map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={skipCategory === key}
                    disabled={skip === "sending"}
                    onClick={() => setSkipCategory(key)}
                    className={cn(
                      "inline-flex min-h-12 items-center rounded-full border px-4 text-base transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50",
                      skipCategory === key
                        ? "border-ink bg-ink text-white"
                        : "border-themed-border bg-white text-ink hover:bg-themed-bg"
                    )}
                  >
                    {STOP_SAFETY_LABELS[key]}
                  </button>
                ))}
              </div>
              <label htmlFor={noteId} className="mt-3 block text-base">
                Anything else our team should know? (optional)
              </label>
              <textarea
                id={noteId}
                value={skipNote}
                onChange={(e) => setSkipNote(e.target.value)}
                maxLength={500}
                rows={2}
                disabled={skip === "sending"}
                className="mt-1 w-full rounded-xl border border-themed-border bg-white p-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void confirmSkip()}
                  disabled={!skipCategory || skip === "sending"}
                  className="inline-flex min-h-12 items-center rounded-full bg-ink px-4 text-base font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {skip === "sending" ? "Skipping..." : "Skip this stop"}
                </button>
                <button
                  type="button"
                  onClick={cancelSkip}
                  disabled={skip === "sending"}
                  className="inline-flex min-h-12 items-center rounded-full px-4 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  Cancel
                </button>
              </div>
              {skipError && (
                <p role="alert" className="mt-2 text-base font-semibold text-[#B42318]">
                  {skipError}
                </p>
              )}
            </div>
          )}

          {skip === "done" && (
            <p role="status" className="px-3 py-2 text-base">
              Skipped. Thanks for telling us. Taking you to your next stop.
            </p>
          )}

          <div className="border-t border-themed-border pt-1">
            <ReportProblem key={reportTargetId} targetId={reportTargetId} isStop={onStop} />
          </div>

          {/* The app itself misbehaving (not this stop): the general feedback form. */}
          <Link href={feedbackHref({ type: "broken", from: pathname })} className={cn(rowClass, "border-t border-themed-border")}>
            <MessageSquare className="h-5 w-5 shrink-0" aria-hidden="true" />
            App not working right? Tell us
          </Link>

          <a href="tel:911" className={cn(rowClass, "border-t border-themed-border font-semibold text-[#B42318]")}>
            <Phone className="h-5 w-5 shrink-0" aria-hidden="true" />
            In an emergency, call 911.
          </a>
        </div>
      )}
    </div>
  );
}
