"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { CREATOR_GUIDELINES_PATH } from "@/lib/constants/legal";
import type { Check } from "@/lib/hunts/workspace/checks";
import type { Problem } from "@/lib/hunts/workspace/plan-save";
import type { PartName, Stop, StopParts } from "@/lib/hunts/workspace/types";
import { MAX_STOP_RADIUS_M, MIN_STOP_RADIUS_M } from "@/lib/play/arrival-check";
import { MAX_SAFETY_NOTES_LENGTH } from "@/lib/play/safety";
import { HAZARD_FLAGS, HAZARD_LABELS, normalizeHazardFlags, STOP_PLACEMENT_REMINDER } from "@/lib/safety/hazards";
import { cn } from "@/lib/utils/cn";
import { ChallengeEditor } from "./challenge-editor";
import { Field, FieldError, fieldId, INPUT_CLASS, LABEL_CLASS, NumberInput, QUIET_BUTTON_CLASS } from "./fields";

const HINT_PLACEHOLDERS = ["Point them the right way", "Narrow it down", "Name the place"];

export type SetPart = <K extends PartName>(part: K, change: Partial<StopParts[K]>, field?: string) => void;

interface StopEditorProps {
  stop: Stop;
  number: number;
  total: number;
  canArrange: boolean;
  checks: readonly Check[];
  problems: readonly Problem[];
  onPart: SetPart;
  onMovePin: (lat: number, lng: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onNext: () => void;
}

export function StopEditor(props: StopEditorProps) {
  const { stop, number, total, canArrange, checks, problems, onPart, onDuplicate, onRemove, onNext } = props;
  const saveError = (part: PartName) => problems.find((p) => p.part === part)?.message;
  const noteOn = (field: Check["field"], rule: string) => checks.find((c) => c.field === field && c.key.includes(`:${rule}:`))?.text;
  const clueError = saveError("clue") ?? noteOn("clue", "clue-names-place");

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <h2 id="stop-editor-title" tabIndex={-1} className="m-0 flex-1 whitespace-nowrap font-[family-name:var(--font-display)] text-xl font-semibold">
          Stop {number}
        </h2>
        {canArrange && (
          <>
            <button type="button" onClick={onDuplicate} className={QUIET_BUTTON_CLASS}>Duplicate</button>
            <button type="button" onClick={onRemove} className={cn(QUIET_BUTTON_CLASS, "text-brand-dark")}>Remove</button>
          </>
        )}
      </div>

      <Field id={fieldId("place")} label="Place">
        <input
          id={fieldId("place")}
          value={stop.place.name}
          placeholder="What is this place called?"
          autoComplete="off"
          onChange={(e) => onPart("place", { name: e.target.value }, "name")}
          className={INPUT_CLASS}
        />
      </Field>
      <PlaceDetails {...props} error={saveError("place")} />

      <Field id={fieldId("clue")} label="Clue" error={clueError}>
        <textarea
          id={fieldId("clue")}
          rows={4}
          value={stop.clue.clue}
          placeholder="Lead players here without naming it"
          aria-invalid={clueError ? true : undefined}
          aria-describedby={clueError ? `${fieldId("clue")}-error` : undefined}
          onChange={(e) => onPart("clue", { clue: e.target.value }, "clue")}
          className={cn(INPUT_CLASS, "leading-normal", clueError && "border-brand")}
        />
      </Field>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className={cn(LABEL_CLASS, "mb-1.5 p-0")}>Hints, vague to obvious</legend>
        {stop.clue.hints.map((hint, i) => (
          <div key={i} className="flex items-center gap-2.5">
            <span aria-hidden="true" className="w-3.5 text-sm font-bold text-themed-muted">{i + 1}</span>
            <textarea
              id={`workspace-hint-${i + 1}`}
              aria-label={`Hint ${i + 1}`}
              rows={2}
              value={hint}
              placeholder={HINT_PLACEHOLDERS[i] ?? "One more hint"}
              onChange={(e) => onPart("clue", { hints: stop.clue.hints.map((h, j) => (j === i ? e.target.value : h)) }, `hint-${i}`)}
              className={cn(INPUT_CLASS, "leading-snug")}
            />
          </div>
        ))}
      </fieldset>

      <PrimerFields stop={stop} error={saveError("primer")} onPart={onPart} needed={checks.some((c) => c.field === "primer" && !c.note)} />
      <ChallengeEditor challenge={stop.challenge} error={saveError("challenge")} onChange={(change, field) => onPart("challenge", change, field)} />

      {total > 1 && (
        <button type="button" onClick={onNext} className="min-h-12 rounded-[14px] bg-brand text-base font-bold text-white transition-colors duration-150 hover:bg-brand-dark">
          {number === total ? "Back to stop 1" : `Next: stop ${number + 1}`}
        </button>
      )}
    </div>
  );
}

/** A section that opens by itself when something in it needs attention. */
function Details({ summary, detail, forceOpen, children }: { summary: string; detail?: string; forceOpen: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  const open = opened || forceOpen;
  return (
    <div className="rounded-xl border border-themed-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpened(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2 text-left"
      >
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className={LABEL_CLASS}>{summary}</span>
          {detail && <span className="text-sm text-themed-muted">{detail}</span>}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-themed-muted transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && <div className="flex flex-col gap-4 px-3.5 pb-4 pt-1">{children}</div>}
    </div>
  );
}

function PlaceDetails({ stop, checks, error, onPart, onMovePin }: StopEditorProps & { error?: string }) {
  const { lat, lng, radius, safetyNotes, hazardFlags } = stop.place;
  const flagged = hazardFlags.map((f) => HAZARD_LABELS[f]).join(", ");
  const needsNote = checks.some((c) => c.field === "safety");
  return (
    <>
      <FieldError id={`${fieldId("place")}-error`}>{error}</FieldError>
      <Details summary="Arrival and safety" detail={[radius === null ? null : `within ${radius} m`, flagged].filter(Boolean).join(", ")} forceOpen={!!error || needsNote}>
        <p className="m-0 text-sm text-themed-muted">
          {STOP_PLACEMENT_REMINDER}{" "}
          <Link href={CREATOR_GUIDELINES_PATH} target="_blank" className="font-semibold text-link underline">Creator guidelines</Link>
        </p>
        <Field id="workspace-radius" label="Arrival distance, in meters" hint={`How close counts as there. ${MIN_STOP_RADIUS_M} to ${MAX_STOP_RADIUS_M}.`}>
          <NumberInput id="workspace-radius" value={radius} describedBy="workspace-radius-hint" onChange={(r) => onPart("place", { radius: r }, "radius")} className="max-w-32" />
        </Field>
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={cn(LABEL_CLASS, "p-0")}>What should players know about this spot?</legend>
          <div className="flex flex-col">
            {HAZARD_FLAGS.map((flag) => (
              <label key={flag} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px]">
                <input
                  type="checkbox"
                  checked={hazardFlags.includes(flag)}
                  onChange={(e) => onPart("place", { hazardFlags: normalizeHazardFlags(e.target.checked ? [...hazardFlags, flag] : hazardFlags.filter((f) => f !== flag)) })}
                  className="h-5 w-5 accent-juniper"
                />
                {HAZARD_LABELS[flag]}
              </label>
            ))}
          </div>
        </fieldset>
        <Field id={fieldId("safety")} label="Safety note" hint="Players read this on the way to the stop.">
          <textarea
            id={fieldId("safety")}
            rows={2}
            maxLength={MAX_SAFETY_NOTES_LENGTH}
            value={safetyNotes}
            placeholder="Use the crosswalk at 3rd Street."
            aria-describedby={`${fieldId("safety")}-hint`}
            onChange={(e) => onPart("place", { safetyNotes: e.target.value }, "safety")}
            className={INPUT_CLASS}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="workspace-lat" label="Latitude">
            <NumberInput id="workspace-lat" value={lat} onChange={(value) => value !== null && onMovePin(value, lng ?? 0)} />
          </Field>
          <Field id="workspace-lng" label="Longitude">
            <NumberInput id="workspace-lng" value={lng} onChange={(value) => value !== null && onMovePin(lat ?? 0, value)} />
          </Field>
        </div>
      </Details>
    </>
  );
}

function PrimerFields({ stop, error, needed, onPart }: { stop: Stop; error?: string; needed: boolean; onPart: SetPart }) {
  const { title, text } = stop.primer;
  return (
    <Details summary="Primer" detail={title.trim() || text.trim() ? title.trim() || "Written" : "Optional"} forceOpen={!!error || needed}>
      <p className="m-0 text-sm text-themed-muted">Players read this before they get the clue, so don&apos;t give the place away. Put the facts the answer depends on here.</p>
      <Field id="workspace-primer-title" label="Primer title">
        <input id="workspace-primer-title" value={title} autoComplete="off" onChange={(e) => onPart("primer", { title: e.target.value }, "title")} className={INPUT_CLASS} />
      </Field>
      <Field id={fieldId("primer")} label="Primer text" error={error}>
        <textarea id={fieldId("primer")} rows={4} value={text} onChange={(e) => onPart("primer", { text: e.target.value }, "text")} className={cn(INPUT_CLASS, "leading-normal")} />
      </Field>
    </Details>
  );
}
