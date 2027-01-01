"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { addStop, duplicateStop, movePin, moveStop, removeStop, setHunt, setPart } from "@/lib/hunts/workspace/edits";
import { applyWriting } from "@/lib/hunts/workspace/ai-writing";
import { UNTITLED } from "@/lib/hunts/workspace/defaults";
import type { Check, CheckField } from "@/lib/hunts/workspace/checks";
import { isWalked } from "@/lib/hunts/walk";
import type { ShortcutAction } from "@/lib/hunts/workspace/shortcuts";
import type { SaveState, WorkspaceStore } from "@/lib/hunts/workspace/store";
import { AiWritingDialog } from "./ai-writing-dialog";
import { ConflictList, FixList } from "./fix-list";
import { fieldId, OUTLINE_BUTTON_CLASS, QUIET_BUTTON_CLASS } from "./fields";
import { PlayerPreview } from "./player-preview";
import { QualityPanel } from "./quality-panel";
import { SettingsStrip } from "./settings-strip";
import { ShortcutsHelp } from "./shortcuts-help";
import { StopEditor, type SetPart } from "./stop-editor";
import { StopList, stopName } from "./stop-list";
import { useChecks } from "./use-checks";
import { useWalks } from "./use-walks";
import { useShortcuts } from "./use-shortcuts";
import { useWorkspaceState } from "./use-workspace-store";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceMap } from "./workspace-map";

const SETTINGS_FIELDS: ReadonlySet<CheckField> = new Set(["description", "minutes"]);
/** The heading of the right-hand column, whether it shows the editor or the preview. */
const TITLE_ID = "stop-editor-title";
const isWide = () => window.matchMedia("(min-width: 1024px)").matches;

/** The stop list, the map and the stop editor on one screen. All state and saving is in the store. */
export function Workspace({ store, creatorPro }: { store: WorkspaceStore; creatorPro: boolean }) {
  const { draft, saved, selectedId, canUndo, save, problems, conflicts, notice } = useWorkspaceState(store);
  const report = useChecks(draft, saved);
  const { walks, record } = useWalks(saved.id);
  const checks = report?.checks ?? null;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [said, setSaid] = useState("");
  const [focus, setFocus] = useState<{ id: string; atTop?: boolean } | null>(null);

  // After the box asked for has been rendered (another stop, an opened section), go to it.
  useEffect(() => {
    if (!focus) return;
    const target = document.getElementById(focus.id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: focus.atTop ? "start" : "center" });
  }, [focus]);

  const { stops } = draft;
  const index = stops.findIndex((s) => s.id === selectedId);
  const stop = index < 0 ? null : stops[index];
  const canArrange = !saved.stopsFrozen;
  const toFix = useMemo(() => {
    if (!checks) return null;
    const counts = new Map<string, number>();
    for (const c of checks) if (c.stopId && !c.note) counts.set(c.stopId, (counts.get(c.stopId) ?? 0) + 1);
    return counts;
  }, [checks]);
  const readyIds = useMemo(() => new Set(toFix ? stops.filter((s) => !toFix.get(s.id)).map((s) => s.id) : []), [stops, toFix]);

  const toWalk = useMemo(() => {
    if (!walks?.needsWalk) return null;
    const byId = new Map(walks.stops.map((w) => [w.findId, w]));
    return stops.filter((s) => !isWalked(byId.get(s.id), s.place)).length;
  }, [walks, stops]);

  const goTo = (stopId: string | null, field: CheckField | null) => {
    if (stopId) store.select(stopId);
    if (field && SETTINGS_FIELDS.has(field)) setSettingsOpen(true);
    // Every other box but the title is in the editor.
    else if (field && field !== "title") setPreviewing(false);
    if (field || stopId) setFocus({ id: field ? fieldId(field) : TITLE_ID });
  };
  const add = useCallback(
    (at: { lat: number | null; lng: number | null; name?: string }) => {
      const id = crypto.randomUUID();
      store.edit((d) => addStop(d, id, at), { select: id });
      setAdding(false);
      setPreviewing(false);
      setSaid(`Added stop ${store.getState().draft.stops.length}.`);
      setFocus({ id: fieldId(at.name ? "clue" : "place") });
    },
    [store]
  );
  const move = (id: string, to: number) => {
    const moved = stops.find((s) => s.id === id);
    store.edit((d) => moveStop(d, id, to));
    if (moved) setSaid(`${stopName(moved)} is now stop ${to + 1} of ${stops.length}.`);
  };
  const setStopPart: SetPart = (part, change, field) => {
    if (stop) store.edit((d) => setPart(d, stop.id, part, change), field ? { group: `${stop.id}:${part}:${field}` } : {});
  };
  const remove = () => {
    if (!stop) return;
    const next = stops[index + 1] ?? stops[index - 1];
    store.edit((d) => removeStop(d, stop.id), { select: next?.id ?? null });
    setSaid(`Removed ${stopName(stop)}. Undo brings it back.`);
    setFocus({ id: next ? TITLE_ID : "workspace-stops" });
  };
  const duplicate = () => {
    if (!stop) return;
    setPreviewing(false);
    const id = crypto.randomUUID();
    store.edit((d) => duplicateStop(d, stop.id, id), { select: id });
    setSaid(`Copied ${stopName(stop)} to stop ${index + 2}.`);
    setFocus({ id: fieldId("place") });
  };
  const undo = () => {
    if (!canUndo) return;
    store.undo();
    setSaid("Undone.");
  };
  const toggleAdd = () => {
    if (!adding && !window.matchMedia("(min-width: 768px)").matches) setFocus({ id: "workspace-map" });
    setAdding(!adding);
  };
  const preview = (on: boolean, moveFocus: boolean) => {
    if (!stop) return;
    setPreviewing(on);
    // Below the three-column width the preview is further down the page; at the top of the screen the whole phone fits.
    if (moveFocus || !isWide()) setFocus({ id: TITLE_ID, atTop: on });
  };
  const step = (by: 1 | -1) => {
    const next = stops[index + by];
    if (next) return goTo(next.id, null);
    if (stop) setSaid(by > 0 ? "This is the last stop." : "This is the first stop.");
  };
  const arrange = (action: () => void) => {
    if (canArrange) action();
    else setSaid("Stops can't be added to a hunt that has been played.");
  };
  const addByKey = () => {
    toggleAdd();
    // Without a mouse the next step is the button on the map that adds a stop in the middle of it.
    setFocus({ id: adding ? TITLE_ID : "workspace-map" });
    setSaid(adding ? "Cancelled adding." : "Adding a stop. Click the map, or use the middle of the map.");
  };
  const SHORTCUT_ACTIONS: Record<ShortcutAction, () => void> = {
    next: () => step(1),
    previous: () => step(-1),
    add: () => arrange(addByKey),
    duplicate: () => arrange(duplicate),
    preview: () => preview(!previewing, true),
    undo,
    help: () => setHelpOpen(true),
  };
  const { lettersOn, setLettersOn } = useShortcuts((action) => SHORTCUT_ACTIONS[action]());
  const quality = <QualityPanel stops={stops} quality={report?.quality ?? null} onGo={(s) => goTo(s.stopId, s.field)} />;

  return (
    <main data-fm-workspace className="flex flex-col bg-themed-bg text-themed-text lg:h-[calc(100dvh-var(--fm-header-h,65px))]">
      <WorkspaceHeader
        huntId={saved.id}
        title={draft.hunt.title}
        save={save}
        canUndo={canUndo}
        settingsOpen={settingsOpen}
        toFix={checks && checks.filter((c) => !c.note).length + problems.length}
        toWalk={toWalk}
        onTitle={(title) => store.edit((d) => setHunt(d, { title }), { group: "hunt:title" })}
        previewing={previewing && !!stop}
        canPreview={!!stop}
        onUndo={undo}
        onTogglePreview={() => preview(!previewing, false)}
        onWriteWithAi={() => setAiOpen(true)}
        onShowShortcuts={() => setHelpOpen(true)}
        onToggleSettings={() => setSettingsOpen((open) => !open)}
        onShowFixes={() => setFocus({ id: "fix-list-title" })}
      />
      <p role="status" className="sr-only">{said}</p>
      <SaveTrouble save={save} huntId={saved.id} onRetry={() => void store.retry()} />
      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-themed-border bg-sky-tint px-5 py-2 text-[15px]">
          <span>{notice}</span>
          <button type="button" onClick={() => store.dismissNotice()} className={QUIET_BUTTON_CLASS}>OK</button>
        </div>
      )}
      <ConflictList stops={stops} conflicts={conflicts} onResolve={(key, keep) => store.resolve(key, keep)} />
      {settingsOpen && (
        <SettingsStrip huntId={saved.id} hunt={draft.hunt} locked={saved.settingsLocked} onChange={(change, group) => store.edit((d) => setHunt(d, change), group ? { group } : {})} />
      )}
      {!canArrange && (
        <p role="note" className="m-0 border-b border-themed-border bg-sky-tint px-5 py-3 text-[15px]">
          This hunt has been played, so its stops can&apos;t be added, removed or reordered. You can still edit what they say.
        </p>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[290px_minmax(0,1fr)] lg:grid-cols-[290px_minmax(0,1fr)_minmax(360px,410px)]">
        <section id="workspace-stops" tabIndex={-1} aria-label="Stops" className="flex min-w-0 flex-col gap-6 px-4 py-5 lg:overflow-y-auto">
          <StopList
            stops={stops}
            selectedId={selectedId}
            toFix={toFix}
            canArrange={canArrange}
            adding={adding}
            onSelect={(id) => {
              setAdding(false);
              store.select(id);
              // Below the three-column width the editor is further down the page.
              if (!isWide()) setFocus({ id: TITLE_ID });
            }}
            onMove={move}
            onToggleAdd={toggleAdd}
          />
          <FixList stops={stops} checks={checks} problems={problems} onGo={(c: Check) => goTo(c.stopId, c.field)} onGoToProblem={(p) => goTo(p.stopId, p.part === "place" ? "safety" : p.part === "challenge" ? "question" : (p.part ?? (p.stopId ? null : "title")))} />
          {/* Last in the column, so a longer or shorter list of ideas moves nothing else. */}
          <div className="hidden lg:block">{quality}</div>
        </section>
        <section id="workspace-map" tabIndex={-1} aria-label="Map" className="h-[60dvh] min-h-[380px] min-w-0 border-y border-themed-border md:h-auto md:min-h-[420px] md:border-x md:border-y-0">
          <WorkspaceMap
            stops={stops}
            selectedId={selectedId}
            readyIds={readyIds}
            center={saved.center}
            canArrange={canArrange}
            adding={adding}
            onSelect={(id) => store.select(id)}
            onMovePin={(id, lat, lng) => store.edit((d) => movePin(d, id, lat, lng), { select: id })}
            onAdd={add}
          />
        </section>
        <section aria-label={previewing && stop ? "Player preview" : "Stop editor"} className="min-w-0 px-5 py-5 md:col-span-2 md:border-t md:border-themed-border lg:col-span-1 lg:overflow-y-auto lg:border-t-0">
          {stop && previewing ? (
            <PlayerPreview stops={stops} index={index} hunt={draft.hunt} metadata={saved.metadata} onGo={(to) => store.select(stops[to].id)} onClose={() => preview(false, true)} />
          ) : stop ? (
            <StopEditor
              key={stop.id}
              stop={stop}
              number={index + 1}
              total={stops.length}
              canArrange={canArrange}
              checks={(checks ?? []).filter((c) => c.stopId === stop.id)}
              problems={problems.filter((p) => p.stopId === stop.id)}
              onPart={setStopPart}
              onMovePin={(lat, lng) => store.edit((d) => movePin(d, stop.id, lat, lng), { group: `${stop.id}:position` })}
              onDuplicate={duplicate}
              onRemove={remove}
              onNext={() => goTo(stops[(index + 1) % stops.length].id, null)}
            />
          ) : (
            <p className="m-0 text-base text-themed-muted">Your stop&apos;s place, clue, hints and challenge will show here.</p>
          )}
        </section>
        {/* Under the editor on narrow screens: above it, a changing list would move the box being typed in. */}
        <div className="border-t border-themed-border px-5 py-6 md:col-span-2 lg:hidden">{quality}</div>
      </div>
      {aiOpen && (
        <AiWritingDialog
          huntId={saved.id}
          draft={draft}
          allowed={creatorPro}
          walks={walks?.stops ?? null}
          onSaveNotes={(stopId, notes) => record(stopId, { notes })}
          onSaveDraft={async () => {
            await store.flush();
            return store.getState().save.kind === "saved";
          }}
          onWritten={(writing, keep) => {
            store.edit((d) => applyWriting(d, writing, keep, UNTITLED));
            setPreviewing(false);
            setSaid("The hunt is written. Undo brings back what was there.");
            setFocus({ id: fieldId("title") });
          }}
          onClose={() => setAiOpen(false)}
        />
      )}
      {helpOpen && <ShortcutsHelp lettersOn={lettersOn} onLettersOn={setLettersOn} onClose={() => setHelpOpen(false)} />}
    </main>
  );
}

function SaveTrouble({ save, huntId, onRetry }: { save: SaveState; huntId: string; onRetry: () => void }) {
  if (save.kind !== "failed" && save.kind !== "locked") return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-themed-border bg-brand-light px-5 py-3 text-[15px]">
      <span>
        <strong>Your latest changes aren&apos;t saved.</strong> {save.message}{" "}
        {save.kind === "failed" && save.retrying && "Trying again on its own. Keep this page open."}
      </span>
      {save.kind === "failed" ? (
        <button type="button" onClick={onRetry} className={OUTLINE_BUTTON_CLASS}>Try again now</button>
      ) : (
        <a href={`/dashboard/hunts/${huntId}`} className={OUTLINE_BUTTON_CLASS}>Open the hunt page</a>
      )}
    </div>
  );
}
