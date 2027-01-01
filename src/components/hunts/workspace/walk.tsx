"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, MapPin } from "lucide-react";
import { checkWalk, isWalked, MAX_WALK_NOTES, PIN_ACCURACY_M, type StopWalk } from "@/lib/hunts/walk";
import { addStop, movePin, setPart } from "@/lib/hunts/workspace/edits";
import { workspacePath } from "@/lib/hunts/workspace/defaults";
import type { WorkspaceStore } from "@/lib/hunts/workspace/store";
import type { Stop } from "@/lib/hunts/workspace/types";
import { challengeKind } from "@/lib/hunts/workspace/challenge-kinds";
import { formatDistance } from "@/lib/play/arrival-check";
import { freshPosition } from "@/lib/play/fresh-fix";
import { distanceMeters } from "@/lib/play/geo-filter";
import { MAX_SAFETY_NOTES_LENGTH } from "@/lib/play/safety";
import type { UserPosition } from "@/lib/play/use-geo-tracking";
import { cn } from "@/lib/utils/cn";
import { ConflictList } from "./fix-list";
import { Field, INPUT_CLASS, OUTLINE_BUTTON_CLASS } from "./fields";
import { stopName } from "./stop-list";
import { usePosition, type Position } from "./use-position";
import { useWalks, type WalkChange, type WalkReply } from "./use-walks";
import { useWorkspaceState } from "./use-workspace-store";
import { saveLabel } from "./workspace-header";

const PRIMARY = "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl px-5 text-lg font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";

/** One stop at a time, held in one hand: is the pin right, and does the stop work when you stand there? */
export function Walk({ store }: { store: WorkspaceStore }) {
  const { draft, saved, selectedId, save, problems, conflicts } = useWorkspaceState(store);
  const { walks, record } = useWalks(saved.id);
  const [locating, setLocating] = useState(false);
  const { position, trouble } = usePosition(locating);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ stopId: string | null; text: string; bad: boolean } | null>(null);

  const [unsaved, setUnsaved] = useState<Record<string, UnsavedNotes>>({});

  const { stops } = draft;
  const index = Math.max(0, stops.findIndex((s) => s.id === selectedId));
  const stop: Stop | undefined = stops[index];
  const byId = new Map(walks?.stops.map((w) => [w.findId, w]));
  const done = (s: Stop) => isWalked(byId.get(s.id), s.place);
  const left = walks ? stops.filter((s) => !done(s)).length : null;

  /** Saves the pin first: the server compares with the pin it holds. */
  const settle = async (stopId: string, change: WalkChange, success: string) => {
    setBusy(true);
    setMessage(null);
    await store.flush();
    const { saved: now, draft: mine } = store.getState();
    const [sent, wanted] = [now.stops.find((s) => s.value.id === stopId)?.value.place, mine.stops.find((s) => s.id === stopId)?.place];
    const pinSaved = !!sent && sent.lat === wanted?.lat && sent.lng === wanted?.lng;
    const reply: WalkReply = pinSaved
      ? await record(stopId, change)
      : { ok: false, message: store.getState().problems.find((p) => p.stopId === stopId)?.message ?? "The pin hasn't saved yet. Check your signal and try again." };
    setBusy(false);
    setMessage({ stopId, text: reply.ok ? success : reply.message, bad: !reply.ok });
  };

  /** A new reading for the tap. The one on screen may be from before they walked here. */
  const reading = async (good: (at: UserPosition) => boolean): Promise<UserPosition | null> => {
    setBusy(true);
    setMessage(null);
    const at = await freshPosition("granted");
    if (at && good(at)) return at;
    setBusy(false);
    setMessage({ stopId: stop?.id ?? null, text: "GPS isn't steady enough yet. Give it a moment in the open and try again.", bad: true });
    return null;
  };
  const confirmHere = async () => {
    const at = stop && (await reading(() => true));
    if (at) await settle(stop.id, { position: at }, "Confirmed. This stop is done.");
  };
  const moveHere = async () => {
    const at = stop && (await reading(usable));
    if (!at) return;
    store.edit((d) => movePin(d, stop.id, at.lat, at.lng));
    await settle(stop.id, { position: at }, "Pin moved to you. This stop is done.");
  };
  const addHere = async () => {
    const at = await reading(usable);
    if (!at) return;
    const id = crypto.randomUUID();
    store.edit((d) => addStop(d, id, { lat: at.lat, lng: at.lng }), { select: id });
    await settle(id, { position: at }, "Stop added where you're standing. Give it a name.");
  };
  const saveNotes = async (stopId: string) => {
    const text = unsaved[stopId]?.text;
    if (text === undefined) return;
    const reply = await record(stopId, { notes: text });
    setUnsaved((all) => {
      // They kept typing while this was on its way: the newer text still has to go.
      if (all[stopId]?.text !== text) return all;
      const { [stopId]: mine, ...others } = all;
      return reply.ok ? others : { ...all, [stopId]: { ...mine, trouble: `Notes not saved. ${reply.message}` } };
    });
  };
  const go = (to: number) => {
    setMessage(null);
    store.select(stops[to].id);
    window.scrollTo({ top: 0 });
  };

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 pb-10 pt-4 text-themed-text">
      <header className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <Link href={workspacePath(saved.id)} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark underline">Full builder</Link>
          <span role="status" className={cn("text-sm", save.kind === "saved" || save.kind === "saving" || save.kind === "pending" ? "text-themed-muted" : "font-semibold text-brand-dark")}>{saveLabel(save)}</span>
        </div>
        <h1 className="m-0 break-words font-[family-name:var(--font-display)] text-2xl font-semibold">Walk {draft.hunt.title}</h1>
        {left !== null && stops.length > 0 && (
          <p className="m-0 text-base text-themed-muted">{left === 0 ? "Every stop is walked." : `${stops.length - left} of ${stops.length} stops walked`}</p>
        )}
      </header>

      <ConflictList stops={stops} conflicts={conflicts} onResolve={(key, keep) => store.resolve(key, keep)} />

      {stops.length > 0 && (
        <nav aria-label="Stops">
          <ol className="m-0 flex list-none flex-wrap gap-2 p-0">
            {stops.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={i === index ? "step" : undefined}
                  aria-label={`Stop ${i + 1}, ${stopName(s)}${done(s) ? ", walked" : ""}`}
                  onClick={() => go(i)}
                  className={cn(
                    "flex h-12 w-12 items-center justify-center rounded-full border-2 text-base font-bold tabular-nums",
                    done(s) ? "border-juniper bg-juniper text-white" : "border-[#8A8371] bg-surface",
                    i === index && "ring-2 ring-ink ring-offset-2"
                  )}
                >
                  {done(s) ? <Check className="h-5 w-5" strokeWidth={3} aria-hidden="true" /> : i + 1}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {stop ? (
        <StopWalkCard
          key={stop.id}
          stop={stop}
          number={index + 1}
          walk={byId.get(stop.id)}
          loaded={walks !== null}
          walked={done(stop)}
          locating={locating}
          position={position}
          trouble={trouble}
          busy={busy}
          problem={problems.find((p) => p.stopId === stop.id)?.message}
          message={message?.stopId === stop.id ? message : null}
          onLocate={() => setLocating(true)}
          onHere={() => void confirmHere()}
          onSelf={() => void settle(stop.id, { self: true }, "Marked as walked on your word. Reviewers will see that.")}
          onMoveHere={() => void moveHere()}
          unsaved={unsaved[stop.id]}
          onTypeNotes={(text) => setUnsaved((all) => ({ ...all, [stop.id]: { text, trouble: "" } }))}
          onSaveNotes={() => void saveNotes(stop.id)}
          onName={(name) => store.edit((d) => setPart(d, stop.id, "place", { name }), { group: `${stop.id}:place:name` })}
          onSafety={(safetyNotes) => store.edit((d) => setPart(d, stop.id, "place", { safetyNotes }), { group: `${stop.id}:place:safety` })}
        />
      ) : (
        <section className="flex flex-col gap-3">
          <p className="m-0 text-base">No stops yet. Go to a place you like and add one where you&apos;re standing.</p>
          {!locating && <LocationAsk onLocate={() => setLocating(true)} />}
          {message && <p role="alert" className="m-0 text-base font-medium text-brand-dark">{message.text}</p>}
        </section>
      )}

      <footer className="flex flex-col gap-3 border-t border-themed-border pt-5">
        {index < stops.length - 1 && (
          <button type="button" onClick={() => go(index + 1)} className={cn(PRIMARY, "bg-ink text-white hover:bg-ink-raised")}>Next: {stopName(stops[index + 1])}</button>
        )}
        {locating && !saved.stopsFrozen && (
          <button type="button" disabled={busy || !usable(position)} onClick={() => void addHere()} className={cn(OUTLINE_BUTTON_CLASS, "min-h-12 w-full text-base")}>
            Add a stop where I am
          </button>
        )}
        {left === 0 && stops.length > 0 && (
          <Link href={`/dashboard/hunts/${saved.id}`} className={cn(PRIMARY, "bg-brand text-white no-underline hover:bg-brand-dark")}>Review and submit</Link>
        )}
      </footer>
    </main>
  );
}

/** Good enough to put a pin on, or to add a stop at. */
const usable = (p: UserPosition | null): boolean => !!p && (p.accuracy === null || p.accuracy <= PIN_ACCURACY_M);

function LocationAsk({ onLocate }: { onLocate: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={onLocate} className={cn(PRIMARY, "bg-brand text-white hover:bg-brand-dark")}>
        <MapPin className="h-5 w-5" aria-hidden="true" />
        Turn on location
      </button>
      <p className="m-0 text-sm text-themed-muted">We compare where you are with the pin. We keep the pin and the time, not your location.</p>
    </div>
  );
}

interface StopWalkCardProps {
  stop: Stop;
  number: number;
  walk: StopWalk | undefined;
  /** Notes can be typed only once the saved ones have arrived. */
  loaded: boolean;
  walked: boolean;
  locating: boolean;
  position: Position | null;
  trouble: string | null;
  busy: boolean;
  problem: string | undefined;
  message: { text: string; bad: boolean } | null;
  onLocate: () => void;
  onHere: () => void;
  onSelf: () => void;
  onMoveHere: () => void;
  unsaved: UnsavedNotes | undefined;
  onTypeNotes: (text: string) => void;
  onSaveNotes: () => void;
  onName: (name: string) => void;
  onSafety: (note: string) => void;
}

function StopWalkCard(props: StopWalkCardProps) {
  const { stop, number, walk, loaded, walked, message, problem, onName, onSafety } = props;
  const { clue, challenge, place } = stop;
  const answer = challengeAnswer(stop);
  // Decided once, so the box doesn't vanish at the first letter.
  const [unnamed] = useState(() => !place.name.trim());
  return (
    <section aria-labelledby="walk-stop" className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <h2 id="walk-stop" className="m-0 break-words font-[family-name:var(--font-display)] text-xl font-semibold">
          {number}. {stopName(stop)}
        </h2>
        {unnamed && (
          <Field id="walk-name" label="Place name">
            <input id="walk-name" value={place.name} autoComplete="off" onChange={(e) => onName(e.target.value)} className={INPUT_CLASS} />
          </Field>
        )}
        <PinCheck {...props} />
        <p role={message?.bad ? "alert" : "status"} className={cn("m-0 text-base font-medium empty:hidden", message?.bad ? "text-brand-dark" : "text-juniper")}>{message?.text}</p>
        {problem && <p role="alert" className="m-0 text-base text-brand-dark">{problem}</p>}
        {walked && !message && <p className="m-0 text-base font-medium text-juniper">Walked. Moving the pin means checking it again.</p>}
      </div>

      {(clue.clue.trim() || challenge.question.trim()) && (
        <div className="flex flex-col gap-3 rounded-2xl border border-themed-border bg-surface p-4">
          <h3 className="m-0 text-base font-bold">Does it work from here?</h3>
          {clue.clue.trim() && <ReadBack label="Clue">{clue.clue}</ReadBack>}
          {challenge.question.trim() && <ReadBack label={`Challenge (${challengeKind(challenge.type).label.toLowerCase()})`}>{challenge.question}</ReadBack>}
          {answer && <ReadBack label="Answer">{answer}</ReadBack>}
        </div>
      )}

      {loaded && <Notes saved={walk?.notes ?? ""} unsaved={props.unsaved} onType={props.onTypeNotes} onSave={props.onSaveNotes} />}

      <Field id="walk-safety" label="Safety note" hint="Traffic, steps, mud, a gate that locks. Players read this on the way.">
        <textarea id="walk-safety" rows={2} maxLength={MAX_SAFETY_NOTES_LENGTH} value={place.safetyNotes} aria-describedby="walk-safety-hint" onChange={(e) => onSafety(e.target.value)} className={INPUT_CLASS} />
      </Field>
    </section>
  );
}

function challengeAnswer({ challenge }: Stop): string {
  const { type, options, correctOption, items, answer } = challenge;
  switch (challengeKind(type).answer) {
    case "options":
      return correctOption === null ? "" : (options[correctOption] ?? "");
    case "order":
      return items.filter((i) => i.trim()).join(", then ");
    default:
      return answer;
  }
}

function ReadBack({ label, children }: { label: string; children: string }) {
  return (
    <div>
      <p className="m-0 text-sm font-semibold text-themed-muted">{label}</p>
      <p className="m-0 whitespace-pre-line break-words text-base">{children}</p>
    </div>
  );
}

/** Where they are against the pin, and the button that fits. */
function PinCheck({ stop, walked, locating, position, trouble, busy, message, onLocate, onHere, onSelf, onMoveHere }: StopWalkCardProps) {
  const { lat, lng } = stop.place;
  const pin = lat === null || lng === null ? null : { lat, lng };
  if (!locating) return walked ? null : <LocationAsk onLocate={onLocate} />;

  const verdict = position && pin ? checkWalk(position, pin) : null;
  const stuck = trouble !== null || verdict?.kind === "weak_gps" || !!message?.bad;
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-base" aria-live="polite">{whereLine(position, pin, verdict, trouble)}</p>
      {pin && !walked && (
        <button type="button" disabled={busy || verdict?.kind !== "inside"} onClick={onHere} className={cn(PRIMARY, "bg-juniper text-white")}>
          <Check className="h-5 w-5" strokeWidth={3} aria-hidden="true" />
          {busy ? "Saving…" : "I'm at the right spot"}
        </button>
      )}
      <button type="button" disabled={busy || !usable(position)} onClick={onMoveHere} className={cn(OUTLINE_BUTTON_CLASS, "min-h-12 w-full text-base")}>
        {pin ? "Move the pin to where I am" : "Put the pin where I am"}
      </button>
      {stuck && pin && !walked && (
        <button type="button" disabled={busy} onClick={onSelf} className="min-h-11 self-start text-left text-base font-semibold text-link underline disabled:opacity-50">
          GPS won&apos;t work here, but I am at the pin
        </button>
      )}
    </div>
  );
}

function whereLine(position: Position | null, pin: { lat: number; lng: number } | null, verdict: ReturnType<typeof checkWalk> | null, trouble: string | null): string {
  if (trouble === "denied") return "Location is off for Findamine. Turn it on in your phone's settings, then come back.";
  if (!position) return trouble ? "No GPS signal yet. Step into the open." : "Finding you…";
  if (position.accuracy !== null && position.accuracy > PIN_ACCURACY_M) {
    return `GPS is only good to ${Math.round(position.accuracy)} m right now. Give it a moment in the open.`;
  }
  if (!pin) return "Found you. This stop has no pin yet.";
  return verdict?.kind === "inside" ? "You're at the pin." : `The pin is ${formatDistance(distanceMeters(position, pin))} away.`;
}

/** What was typed at a stop and hasn't been saved. Kept while they move between stops, so a dead spot loses nothing. */
interface UnsavedNotes {
  text: string;
  trouble: string;
}

interface NotesProps {
  /** As the server has them; they can change underneath, from a computer. */
  saved: string;
  unsaved: UnsavedNotes | undefined;
  onType: (text: string) => void;
  onSave: () => void;
}

/** Saved when they leave the box. */
function Notes({ saved, unsaved, onType, onSave }: NotesProps) {
  return (
    <Field id="walk-notes" label="What's here?" hint="Signs, dates, odd details, what you can count. Only you see these. They're what the clue and challenge get written from." error={unsaved?.trouble}>
      <textarea id="walk-notes" rows={4} maxLength={MAX_WALK_NOTES} value={unsaved?.text ?? saved} aria-describedby="walk-notes-hint" onChange={(e) => onType(e.target.value)} onBlur={onSave} className={INPUT_CLASS} />
      {unsaved?.trouble && <button type="button" onClick={onSave} className={cn(OUTLINE_BUTTON_CLASS, "self-start")}>Save notes again</button>}
    </Field>
  );
}
