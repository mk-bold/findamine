"use client";

import { Plus, X } from "lucide-react";
import { CHALLENGE_KINDS, challengeKind } from "@/lib/hunts/workspace/challenge-kinds";
import type { ChallengePart } from "@/lib/hunts/workspace/types";
import { cn } from "@/lib/utils/cn";
import { ChoiceGroup, Field, fieldId, INPUT_CLASS, LABEL_CLASS, OUTLINE_BUTTON_CLASS, QUIET_BUTTON_CLASS } from "./fields";

const MAX_OPTIONS = 6;
const MAX_ITEMS = 8;
const MIN_ROWS = 2;

interface ChallengeEditorProps {
  challenge: ChallengePart;
  error?: string;
  onChange: (change: Partial<ChallengePart>, field?: string) => void;
}

export function ChallengeEditor({ challenge, error, onChange }: ChallengeEditorProps) {
  const { answer } = challengeKind(challenge.type);
  if (challenge.libraryTaskId) return <LibraryChallenge challenge={challenge} onChange={onChange} />;
  return (
    <div className="flex flex-col gap-4">
      <ChoiceGroup id={fieldId("kind")} label="Challenge" value={challenge.type} options={CHALLENGE_KINDS} onChange={(type) => onChange({ type })} />
      <Field id={fieldId("question")} label="What should they do or answer here?" error={error}>
        <textarea
          id={fieldId("question")}
          rows={3}
          value={challenge.question}
          onChange={(e) => onChange({ question: e.target.value }, "question")}
          className={cn(INPUT_CLASS, "leading-normal")}
        />
      </Field>
      {answer === "options" && <Options challenge={challenge} onChange={onChange} />}
      {answer === "order" && <Items items={challenge.items} onChange={onChange} />}
      {(answer === "number" || answer === "text") && (
        <Field id={fieldId("answer")} label="Answer" hint={answer === "number" ? "A plain number. Leave it empty to accept any number." : "Leave it empty to accept any answer. If you fill it in, players have to type it exactly."}>
          <input
            id={fieldId("answer")}
            value={challenge.answer}
            inputMode={answer === "number" ? "decimal" : undefined}
            autoComplete="off"
            aria-describedby={`${fieldId("answer")}-hint`}
            onChange={(e) => onChange({ answer: e.target.value }, "answer")}
            className={INPUT_CLASS}
          />
        </Field>
      )}
      {answer === "none" && <p className="m-0 text-sm text-themed-muted">Any {challenge.type === "photo_observation" ? "photo" : challenge.type === "sketch_draw" ? "sketch" : "recording"} completes this challenge.</p>}
    </div>
  );
}

function Options({ challenge, onChange }: Pick<ChallengeEditorProps, "challenge" | "onChange">) {
  const { options, correctOption } = challenge;
  const remove = (at: number) =>
    onChange({
      options: options.filter((_, i) => i !== at),
      correctOption: correctOption === null || correctOption === at ? null : correctOption > at ? correctOption - 1 : correctOption,
    });
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className={cn(LABEL_CLASS, "mb-1.5 p-0")}>Answers. Mark the right one.</legend>
      {options.map((option, i) => (
        <div key={i} className="flex items-center gap-1">
          <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
            <input type="radio" name="correct-answer" checked={correctOption === i} onChange={() => onChange({ correctOption: i })} className="h-5 w-5 accent-juniper" />
            <span className="sr-only">Answer {i + 1} is right</span>
          </label>
          <input
            id={i === 0 ? fieldId("answer") : undefined}
            value={option}
            aria-label={`Answer ${i + 1}`}
            autoComplete="off"
            onChange={(e) => onChange({ options: options.map((o, j) => (j === i ? e.target.value : o)) }, `option-${i}`)}
            className={INPUT_CLASS}
          />
          <RemoveRow label={`Remove answer ${i + 1}`} hidden={options.length <= MIN_ROWS} onClick={() => remove(i)} />
        </div>
      ))}
      {options.length < MAX_OPTIONS && <AddRow label="Add an answer" onClick={() => onChange({ options: [...options, ""] })} />}
    </fieldset>
  );
}

function Items({ items, onChange }: { items: string[]; onChange: ChallengeEditorProps["onChange"] }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className={cn(LABEL_CLASS, "mb-1.5 p-0")}>List them in the right order. Players see them mixed up.</legend>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-1">
          <span aria-hidden="true" className="w-6 shrink-0 text-sm font-bold text-themed-muted">{i + 1}</span>
          <input
            id={i === 0 ? fieldId("answer") : undefined}
            value={item}
            aria-label={`Item ${i + 1}`}
            autoComplete="off"
            onChange={(e) => onChange({ items: items.map((x, j) => (j === i ? e.target.value : x)) }, `item-${i}`)}
            className={INPUT_CLASS}
          />
          <RemoveRow label={`Remove item ${i + 1}`} hidden={items.length <= MIN_ROWS} onClick={() => onChange({ items: items.filter((_, j) => j !== i) })} />
        </div>
      ))}
      {items.length < MAX_ITEMS && <AddRow label="Add an item" onClick={() => onChange({ items: [...items, ""] })} />}
    </fieldset>
  );
}

function RemoveRow({ label, hidden, onClick }: { label: string; hidden: boolean; onClick: () => void }) {
  if (hidden) return null;
  return (
    <button type="button" aria-label={label} onClick={onClick} className={cn(QUIET_BUTTON_CLASS, "w-11 shrink-0 px-0 text-themed-muted")}>
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn(QUIET_BUTTON_CLASS, "self-start")}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );
}

function LibraryChallenge({ challenge, onChange }: Pick<ChallengeEditorProps, "challenge" | "onChange">) {
  return (
    <section aria-label="Challenge" className="flex flex-col items-start gap-2 rounded-xl border border-themed-border p-3.5">
      <span className={LABEL_CLASS}>Challenge from the library: {challengeKind(challenge.type).label}</span>
      <p id={fieldId("question")} tabIndex={-1} className="m-0 text-base">{challenge.question || challenge.title}</p>
      <p className="m-0 text-sm text-themed-muted">Library challenges are used as written. To change this one, make your own copy.</p>
      <button type="button" onClick={() => onChange({ libraryTaskId: null })} className={OUTLINE_BUTTON_CLASS}>Make my own copy</button>
    </section>
  );
}
