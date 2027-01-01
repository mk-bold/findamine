"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MAX_WALK_NOTES, type StopWalk } from "@/lib/hunts/walk";
import { hasOwnWriting, MAX_AI_STOPS, MAX_IDEA, MIN_AI_STOPS, type HuntWriting } from "@/lib/hunts/workspace/ai-writing";
import type { Draft } from "@/lib/hunts/workspace/types";
import { cn } from "@/lib/utils/cn";
import { ChoiceGroup, Field, INPUT_CLASS, LABEL_CLASS, OUTLINE_BUTTON_CLASS } from "./fields";
import { stopName } from "./stop-list";
import type { WalkReply } from "./use-walks";

const PRIMARY = "inline-flex min-h-12 items-center justify-center rounded-[14px] bg-brand px-5 text-base font-bold text-white no-underline transition-colors duration-150 hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";

interface AiWritingDialogProps {
  huntId: string;
  draft: Draft;
  /** Creator Pro, as the server decided it. The route checks again. */
  allowed: boolean;
  /** Null while loading. */
  walks: readonly StopWalk[] | null;
  onSaveNotes: (stopId: string, notes: string) => Promise<WalkReply>;
  /** Everything on screen has to be on the server before the server writes from it. */
  onSaveDraft: () => Promise<boolean>;
  onWritten: (writing: HuntWriting, keep: boolean) => void;
  onClose: () => void;
}

export function AiWritingDialog(props: AiWritingDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="ai-writing-title"
      onClose={props.onClose}
      // Escape while it is writing would throw the result away.
      onCancel={(e) => busy.current && e.preventDefault()}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-themed-border bg-surface p-0 text-themed-text shadow-raised backdrop:bg-ink/40"
    >
      <div className="flex flex-col gap-5 p-5">
        <h2 id="ai-writing-title" className="m-0 font-[family-name:var(--font-display)] text-2xl font-semibold">Write with AI</h2>
        <Body {...props} onBusy={(on) => (busy.current = on)} onDismiss={() => ref.current?.close()} />
      </div>
    </dialog>
  );
}

function Body(props: AiWritingDialogProps & { onBusy: (on: boolean) => void; onDismiss: () => void }) {
  const { draft, allowed, walks, onDismiss } = props;
  const count = draft.stops.length;
  const unnamed = draft.stops.findIndex((s) => !s.place.name.trim());
  const blocked = !allowed
    ? "Writing with AI is part of Creator Pro."
    : count < MIN_AI_STOPS || count > MAX_AI_STOPS
      ? `It works on hunts of ${MIN_AI_STOPS} to ${MAX_AI_STOPS} stops. You have ${count}.`
      : unnamed >= 0
        ? `Name the place at stop ${unnamed + 1} first.`
        : null;
  if (blocked) {
    return (
      <>
        <p className="m-0 text-base">You choose the places and say what&apos;s there. It writes the story, clues, hints and challenges around them, and you can change every word.</p>
        <p className="m-0 text-base font-semibold">{blocked}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onDismiss} className={OUTLINE_BUTTON_CLASS}>Close</button>
          {!allowed && <Link href="/pricing" className={PRIMARY}>See Creator Pro</Link>}
        </div>
      </>
    );
  }
  if (walks === null) {
    return (
      <>
        <p role="status" className="m-0 text-base text-themed-muted">Loading your notes…</p>
        <button type="button" onClick={onDismiss} className={cn(OUTLINE_BUTTON_CLASS, "self-end")}>Close</button>
      </>
    );
  }
  return <WritingForm {...props} walks={walks} />;
}

function WritingForm({ huntId, draft, walks, onSaveNotes, onSaveDraft, onWritten, onBusy, onDismiss }: AiWritingDialogProps & { walks: readonly StopWalk[]; onBusy: (on: boolean) => void; onDismiss: () => void }) {
  const saved = new Map(walks.map((w) => [w.findId, w.notes]));
  // Only what was typed here: the saved notes can change underneath, from a phone at the stop.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const notesFor = (stopId: string) => typed[stopId] ?? saved.get(stopId) ?? "";
  const request = useRef<AbortController | null>(null);
  // Closed or left while it was writing: the answer must not land in a hunt they have moved on from.
  useEffect(() => () => request.current?.abort(), []);
  const [idea, setIdea] = useState("");
  const written = hasOwnWriting(draft);
  const [mode, setMode] = useState<"keep" | "replace">(written ? "keep" : "replace");
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const bare = draft.stops.filter((s) => !notesFor(s.id).trim()).length;

  const attempt = async (signal: AbortSignal): Promise<string | null> => {
    if (!(await onSaveDraft())) return "Your latest changes aren't saved yet, so there's nothing to write from. Close this, fix what's marked as not saved, then try again.";
    for (const stop of draft.stops) {
      const text = typed[stop.id];
      if (text === undefined || text.trim() === (saved.get(stop.id) ?? "").trim()) continue;
      const reply = await onSaveNotes(stop.id, text);
      if (!reply.ok) return `Notes not saved. ${reply.message}`;
    }
    if (signal.aborted) return null;
    const keep = mode === "keep";
    const res = await fetch(`/api/v1/hunts/${encodeURIComponent(huntId)}/ai-writing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idea, keep }),
      signal,
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { writing?: HuntWriting; error?: string } | null;
    if (signal.aborted) return null;
    if (!res?.ok || !data?.writing) return data?.error ?? "That took too long or the connection dropped. Nothing was changed. Try again.";
    onWritten(data.writing, keep);
    return null;
  };
  const start = async () => {
    setWriting(true);
    onBusy(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    const trouble = await attempt(controller.signal);
    if (controller.signal.aborted) return;
    onBusy(false);
    if (trouble === null) return onDismiss();
    setWriting(false);
    setError(trouble);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void start();
      }}
      className="flex flex-col gap-5"
    >
      <fieldset disabled={writing} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
        <Field id="ai-idea" label="What's the story?" hint="One line is plenty: who players are, or what went wrong. Leave it empty to be surprised.">
          <textarea id="ai-idea" rows={2} maxLength={MAX_IDEA} value={idea} placeholder="The campus squirrels have unionized and somebody has to negotiate" aria-describedby="ai-idea-hint" onChange={(e) => setIdea(e.target.value)} className={INPUT_CLASS} />
        </Field>
        <div className="flex flex-col gap-3">
          <div>
            <h3 className={cn(LABEL_CLASS, "m-0")}>What&apos;s at each stop?</h3>
            <p className="m-0 mt-1 text-sm text-themed-muted">It hasn&apos;t seen these places. Signs, dates, odd details and things to count are what make the clues good.</p>
          </div>
          {draft.stops.map((stop, i) => (
            <div key={stop.id} className="flex flex-col gap-1.5">
              <label htmlFor={`ai-notes-${i}`} className="text-[15px]">{i + 1}. {stopName(stop)}</label>
              <textarea id={`ai-notes-${i}`} rows={2} maxLength={MAX_WALK_NOTES} value={notesFor(stop.id)} onChange={(e) => setTyped({ ...typed, [stop.id]: e.target.value })} className={INPUT_CLASS} />
            </div>
          ))}
        </div>
        {written && (
          <ChoiceGroup
            label="What you've already written"
            value={mode}
            options={[{ value: "keep", label: "Keep it, fill the gaps" }, { value: "replace", label: "Replace it all" }]}
            onChange={setMode}
          />
        )}
      </fieldset>
      <p className="m-0 text-sm text-themed-muted">
        {bare > 0 && `${bare === 1 ? "One stop has" : `${bare} stops have`} no notes, so the challenge there will be a photo or something to write. `}
        Pins, place names and safety notes don&apos;t change. Undo brings everything back.
      </p>
      {error && <p role="alert" className="m-0 text-base font-medium text-brand-dark">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span role="status" className="mr-auto text-[15px]">{writing && "Writing. This can take a few minutes, so keep this page open."}</span>
        <button type="button" disabled={writing} onClick={onDismiss} className={OUTLINE_BUTTON_CLASS}>Cancel</button>
        <button type="submit" disabled={writing} className={PRIMARY}>{writing ? "Writing…" : "Write the hunt"}</button>
      </div>
    </form>
  );
}
