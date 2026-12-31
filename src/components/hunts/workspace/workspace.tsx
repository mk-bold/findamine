"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { addStop, duplicateStop, movePin, moveStop, removeStop, setHunt, setPart } from "@/lib/hunts/workspace/edits";
import type { Check, CheckField } from "@/lib/hunts/workspace/checks";
import type { SaveState, WorkspaceStore } from "@/lib/hunts/workspace/store";
import { ConflictList, FixList } from "./fix-list";
import { fieldId, OUTLINE_BUTTON_CLASS, QUIET_BUTTON_CLASS } from "./fields";
import { SettingsStrip } from "./settings-strip";
import { StopEditor, type SetPart } from "./stop-editor";
import { StopList, stopName } from "./stop-list";
import { useChecks } from "./use-checks";
import { useWorkspaceState } from "./use-workspace-store";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceMap } from "./workspace-map";

const SETTINGS_FIELDS: ReadonlySet<CheckField> = new Set(["description"]);
const TITLE_ID = "stop-editor-title";

/** The stop list, the map and the stop editor on one screen. All state and saving is in the store. */
export function Workspace({ store }: { store: WorkspaceStore }) {
  const { draft, saved, selectedId, canUndo, save, problems, conflicts, notice } = useWorkspaceState(store);
  const checks = useChecks(draft, saved);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState("");
  const [focus, setFocus] = useState<{ id: string } | null>(null);

  // After the box asked for has been rendered (another stop, an opened section), go to it.
  useEffect(() => {
    if (!focus) return;
    const target = document.getElementById(focus.id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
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

  const goTo = (stopId: string | null, field: CheckField | null) => {
    if (stopId) store.select(stopId);
    if (field && SETTINGS_FIELDS.has(field)) setSettingsOpen(true);
    if (field || stopId) setFocus({ id: field ? fieldId(field) : TITLE_ID });
  };
  const add = useCallback(
    (at: { lat: number | null; lng: number | null; name?: string }) => {
      const id = crypto.randomUUID();
      store.edit((d) => addStop(d, id, at), { select: id });
      setAdding(false);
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
    const id = crypto.randomUUID();
    store.edit((d) => duplicateStop(d, stop.id, id), { select: id });
    setSaid(`Copied ${stopName(stop)} to stop ${index + 2}.`);
    setFocus({ id: fieldId("place") });
  };

  return (
    <main data-fm-workspace className="flex flex-col bg-themed-bg text-themed-text lg:h-[calc(100dvh-var(--fm-header-h,65px))]">
      <WorkspaceHeader
        huntId={saved.id}
        title={draft.hunt.title}
        save={save}
        canUndo={canUndo}
        settingsOpen={settingsOpen}
        toFix={checks && checks.filter((c) => !c.note).length + problems.length}
        onTitle={(title) => store.edit((d) => setHunt(d, { title }), { group: "hunt:title" })}
        onUndo={() => {
          store.undo();
          setSaid("Undone.");
        }}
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
              if (!window.matchMedia("(min-width: 1024px)").matches) setFocus({ id: TITLE_ID });
            }}
            onMove={move}
            onToggleAdd={() => {
              if (!adding && !window.matchMedia("(min-width: 768px)").matches) setFocus({ id: "workspace-map" });
              setAdding(!adding);
            }}
          />
          <FixList stops={stops} checks={checks} problems={problems} onGo={(c: Check) => goTo(c.stopId, c.field)} onGoToProblem={(p) => goTo(p.stopId, p.part === "place" ? "safety" : p.part === "challenge" ? "question" : (p.part ?? (p.stopId ? null : "title")))} />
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
        {/* The player preview (B4) takes this column's place while it is on. */}
        <section aria-label="Stop editor" className="min-w-0 px-5 py-5 md:col-span-2 md:border-t md:border-themed-border lg:col-span-1 lg:overflow-y-auto lg:border-t-0">
          {stop ? (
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
      </div>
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
