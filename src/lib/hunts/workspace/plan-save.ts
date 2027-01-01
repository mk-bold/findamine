import { fieldConflictKey, fieldKey, partConflictKey, type Conflict } from "./merge";
import { partKey, partProblem } from "./parts";
import { HUNT_FIELD_NAMES, PART_NAMES } from "./types";
import type { Draft, HuntFieldName, PartName, SavedHunt, SavedStop, Stop } from "./types";

/**
 * What still has to be sent, worked out by comparing the draft with what the
 * server last confirmed. Nothing is queued: after every reply the next step
 * is worked out again, so a change made while a save was on its way is simply
 * still different and goes out next.
 */

export type SaveStep = { key: string; value: string } & (
  | { kind: "hunt"; fields: HuntFieldName[] }
  | { kind: "remove"; stop: SavedStop }
  | { kind: "create"; stop: Stop }
  | { kind: "part"; part: PartName; stop: Stop; saved: SavedStop }
  | { kind: "order"; order: string[] }
);

/** A change that can't be saved as it stands. It is tried again once its value changes. */
export interface Problem {
  key: string;
  stopId: string | null;
  part: PartName | null;
  value: string;
  message: string;
}

export function pendingSteps(saved: SavedHunt, draft: Draft, conflicts: readonly Conflict[] = []): SaveStep[] {
  const undecided = new Set(conflicts.map((c) => c.key));
  const savedById = new Map(saved.stops.map((s) => [s.value.id, s]));
  const draftIds = draft.stops.map((s) => s.id);
  const steps: SaveStep[] = [];

  const fields = HUNT_FIELD_NAMES.filter(
    (f) => !undecided.has(fieldConflictKey(f)) && fieldKey(saved.hunt, f) !== fieldKey(draft.hunt, f)
  );
  // One step per field: a refused title must not hold back the description.
  for (const field of fields) steps.push({ key: fieldConflictKey(field), value: fieldKey(draft.hunt, field), kind: "hunt", fields: [field] });

  for (const stop of saved.stops) {
    const { id } = stop.value;
    if (!draftIds.includes(id)) steps.push({ key: `${id}:remove`, value: "", kind: "remove", stop });
  }
  for (const stop of draft.stops) {
    const known = savedById.get(stop.id);
    if (!known) {
      steps.push({ key: `${stop.id}:create`, value: "", kind: "create", stop });
      continue;
    }
    for (const part of PART_NAMES) {
      const key = partConflictKey(stop.id, part);
      const value = partKey(part, stop);
      if (!undecided.has(key) && value !== partKey(part, known.value)) steps.push({ key, value, kind: "part", part, stop, saved: known });
    }
  }
  // Only once both sides hold the same stops; creating and removing come first.
  const savedOrder = saved.stops.map((s) => s.value.id);
  if (savedOrder.length === draftIds.length && savedOrder.every((id) => draftIds.includes(id)) && savedOrder.join() !== draftIds.join()) {
    steps.push({ key: "order", value: draftIds.join(), kind: "order", order: draftIds });
  }
  return steps;
}

/** Problems the browser can already see. */
export function localProblems(steps: readonly SaveStep[]): Problem[] {
  return steps.flatMap((step): Problem[] => {
    if (step.kind === "hunt" && step.fields.includes("title") && step.value === '""') {
      return [{ key: step.key, stopId: null, part: null, value: step.value, message: "Give the hunt a title." }];
    }
    if (step.kind !== "part") return [];
    const message = partProblem(step.part, step.stop);
    return message ? [{ key: step.key, stopId: step.stop.id, part: step.part, value: step.value, message }] : [];
  });
}
