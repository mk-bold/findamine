"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

interface ConfirmActionProps {
  /** The button that asks. */
  label: string;
  /** Full accessible name for the button when `label` alone is ambiguous ("Remove"). */
  accessibleLabel?: string;
  question: string;
  /** What will happen, in a sentence or two. */
  children: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  danger?: boolean;
  disabled?: boolean;
  /** Do it. Resolves to what went wrong, or null; the caller then moves on from there. */
  onConfirm: () => Promise<string | null>;
  className?: string;
}

/**
 * A button that asks once, in place, before doing something that is hard to
 * undo. Opening it moves focus to the question; Escape or Cancel
 * puts it back on the button.
 */
export function ConfirmAction({
  label,
  accessibleLabel,
  question,
  children,
  confirmLabel,
  busyLabel,
  danger = true,
  disabled = false,
  onConfirm,
  className,
}: ConfirmActionProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const id = useId();

  useEffect(() => {
    if (open) panel.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  function cancel() {
    if (busy) return;
    returnFocus.current = true;
    setError("");
    setOpen(false);
  }

  async function confirm() {
    setBusy(true);
    setError("");
    const problem = await onConfirm();
    setBusy(false);
    if (problem) setError(problem);
    else setOpen(false);
  }

  if (!open) {
    return (
      <Button
        ref={trigger}
        variant="secondary"
        aria-label={accessibleLabel}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={cn(danger && "text-error", className)}
      >
        {label}
      </Button>
    );
  }

  return (
    <div
      ref={panel}
      role="group"
      tabIndex={-1}
      aria-labelledby={`${id}-q`}
      aria-describedby={`${id}-d`}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancel();
      }}
      className="w-full rounded-2xl border border-themed-border bg-themed-bg p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
    >
      <p id={`${id}-q`} className="m-0 text-base font-semibold text-themed-text [overflow-wrap:anywhere]">
        {question}
      </p>
      <p id={`${id}-d`} className="m-0 mt-1 text-sm text-themed-muted">
        {children}
      </p>
      {error && (
        <p role="alert" className="m-0 mt-2 text-sm font-medium text-error">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Button onClick={confirm} disabled={busy} className={cn(danger && "bg-error hover:bg-error/90")}>
          {busy ? busyLabel : confirmLabel}
        </Button>
        <Button variant="secondary" onClick={cancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
