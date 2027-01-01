"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils/cn";
import type { CheckField } from "@/lib/hunts/workspace/checks";

/** Shared form pieces. Text is 16px so phones don't zoom in on focus; every target is at least 44px. */

export const INPUT_CLASS =
  "block w-full min-w-0 rounded-xl border border-[#8A8371] bg-surface px-3.5 py-2.5 text-base text-themed-text placeholder:text-themed-muted read-only:bg-themed-bg disabled:bg-themed-bg disabled:text-themed-muted";
export const LABEL_CLASS = "text-sm font-semibold text-themed-text";
export const QUIET_BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-themed-text transition-colors duration-150 hover:bg-themed-text/5 disabled:cursor-not-allowed disabled:text-themed-muted";
export const OUTLINE_BUTTON_CLASS = cn(QUIET_BUTTON_CLASS, "border border-themed-border bg-surface");

/** The id a check jumps to. */
export const fieldId = (field: CheckField): string => `workspace-${field}`;

export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL_CLASS}>{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="m-0 text-sm text-themed-muted">{hint}</p>}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  return children ? <p id={id} className="m-0 text-sm font-medium text-brand-dark">{children}</p> : null;
}

interface NumberInputProps {
  id: string;
  value: number | null;
  onChange: (value: number | null) => void;
  describedBy?: string;
  disabled?: boolean;
  className?: string;
}

/** Keeps what was typed ("40.", "-") while it isn't a number yet, and follows changes made elsewhere (a dragged pin). */
export function NumberInput({ id, value, onChange, describedBy, disabled, className }: NumberInputProps) {
  const [typed, setTyped] = useState<{ text: string; value: number | null } | null>(null);
  const text = typed && typed.value === value ? typed.text : value === null ? "" : String(value);
  return (
    <input
      id={id}
      inputMode="decimal"
      autoComplete="off"
      value={text}
      disabled={disabled}
      aria-describedby={describedBy}
      onChange={(e) => {
        const next = e.target.value;
        const parsed = next.trim() === "" ? null : Number(next);
        const usable = parsed === null || Number.isFinite(parsed) ? parsed : value;
        setTyped({ text: next, value: usable });
        if (usable !== value) onChange(usable);
      }}
      onBlur={() => setTyped(null)}
      className={cn(INPUT_CLASS, className)}
    />
  );
}

interface ChoiceGroupProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
  note?: string;
  id?: string;
}

/** One choice out of a few, as pills. Real radio buttons, so arrow keys and screen readers work as expected. */
export function ChoiceGroup<T extends string>({ label, value, options, onChange, disabled, note, id }: ChoiceGroupProps<T>) {
  const name = `choice-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <fieldset id={id} tabIndex={id ? -1 : undefined} disabled={disabled} className="m-0 min-w-0 border-0 p-0">
      <legend className={cn(LABEL_CLASS, "mb-1.5 p-0")}>{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3.5 text-sm font-semibold transition-colors duration-150 has-focus-visible:ring-2 has-focus-visible:ring-link has-focus-visible:ring-offset-2",
              option.value === value ? "border-ink bg-ink text-white" : "border-themed-border bg-surface text-themed-text hover:bg-themed-bg",
              disabled && "cursor-not-allowed opacity-60"
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
      {note && <p className="m-0 mt-1.5 max-w-[46ch] text-sm text-themed-muted">{note}</p>}
    </fieldset>
  );
}
