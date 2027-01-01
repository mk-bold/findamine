import { partKey } from "./parts";
import { HUNT_FIELD_NAMES, PART_NAMES } from "./types";
import type { Draft, HuntFieldName, HuntFields, PartName, SavedHunt, SavedStop, Stop, StopParts } from "./types";

/**
 * Bringing in what the server holds now (another tab, another person, or
 * edits recovered after a crash) without losing either side.
 *
 * For each part: only one side changed it, that side wins. Both changed it to
 * different things: a conflict. The writer's own text stays on screen, it is
 * not saved, and they choose.
 */

export type Conflict =
  | { key: string; stopId: string; part: PartName; theirs: StopParts[PartName] }
  | { key: string; stopId: null; part: HuntFieldName; theirs: HuntFields[HuntFieldName] };

export interface MergeResult {
  draft: Draft;
  conflicts: Conflict[];
  /** Whether anything on screen changed because of the server's version. */
  tookTheirs: boolean;
}

export const partConflictKey = (stopId: string, part: PartName): string => `${stopId}:${part}`;
export const fieldConflictKey = (field: HuntFieldName): string => `hunt:${field}`;

export const fieldKey = (hunt: HuntFields, field: HuntFieldName): string => {
  const value = hunt[field];
  return JSON.stringify(typeof value === "string" ? value.trim() : value);
};

type Verdict = "same" | "mine" | "theirs" | "conflict";

function judge(base: string, mine: string, theirs: string, already: boolean): Verdict {
  if (mine === theirs) return "same";
  // An undecided conflict stays one until the writer chooses, even though the
  // server's version has become the base in the meantime.
  if (already) return "conflict";
  if (mine === base) return "theirs";
  return theirs === base ? "mine" : "conflict";
}

function mergeHunt(base: SavedHunt, draft: Draft, server: SavedHunt, open: ReadonlySet<string>) {
  const conflicts: Conflict[] = [];
  const taken: Partial<HuntFields> = {};
  for (const field of HUNT_FIELD_NAMES) {
    const key = fieldConflictKey(field);
    const verdict = judge(fieldKey(base.hunt, field), fieldKey(draft.hunt, field), fieldKey(server.hunt, field), open.has(key));
    if (verdict === "theirs") Object.assign(taken, { [field]: server.hunt[field] });
    if (verdict === "conflict") conflicts.push({ key, stopId: null, part: field, theirs: server.hunt[field] });
  }
  return { hunt: { ...draft.hunt, ...taken }, conflicts, took: Object.keys(taken).length > 0 };
}

function mergeStop(base: Stop | undefined, mine: Stop, theirs: Stop, open: ReadonlySet<string>) {
  const conflicts: Conflict[] = [];
  let merged = mine;
  for (const part of PART_NAMES) {
    const key = partConflictKey(mine.id, part);
    // A stop this tab was still creating has no base: the server's copy is what this tab sent.
    const verdict = judge(partKey(part, base ?? theirs), partKey(part, mine), partKey(part, theirs), open.has(key));
    if (verdict === "theirs") merged = { ...merged, [part]: theirs[part] };
    if (verdict === "conflict") conflicts.push({ key, stopId: mine.id, part, theirs: theirs[part] });
  }
  return { stop: merged, conflicts, took: merged !== mine };
}

const changedSince = (base: SavedStop, value: Stop) => PART_NAMES.some((p) => partKey(p, base.value) !== partKey(p, value));
const ids = (stops: ReadonlyArray<{ id: string }>) => stops.map((s) => s.id);
const savedIds = (saved: SavedHunt) => saved.stops.map((s) => s.value.id);

/** Order of `list` among the ids both lists have. */
const common = (list: string[], other: string[]) => list.filter((id) => other.includes(id));

/** The writer's order if they changed it, otherwise the server's, with the other side's extra stops kept near their neighbours. */
function mergeOrder(base: string[], mine: string[], theirs: string[]): string[] {
  const reordered = common(mine, base).join() !== common(base, mine).join();
  const [lead, extra] = reordered ? [mine, theirs] : [theirs, mine];
  return extra.reduce<string[]>((order, id, i) => {
    if (order.includes(id)) return order;
    const before = extra.slice(0, i).reverse().find((x) => order.includes(x));
    const at = before === undefined ? (i === 0 ? 0 : order.length) : order.indexOf(before) + 1;
    return [...order.slice(0, at), id, ...order.slice(at)];
  }, lead);
}

export function mergeServer(
  base: SavedHunt,
  draft: Draft,
  server: SavedHunt,
  openConflicts: readonly Conflict[] = []
): MergeResult {
  const open = new Set(openConflicts.map((c) => c.key));
  const hunt = mergeHunt(base, draft, server, open);
  const conflicts = [...hunt.conflicts];
  let tookTheirs = hunt.took;
  const baseById = new Map(base.stops.map((s) => [s.value.id, s]));
  const serverById = new Map(server.stops.map((s) => [s.value.id, s]));
  const kept = new Map<string, Stop>();

  for (const mine of draft.stops) {
    const was = baseById.get(mine.id);
    const now = serverById.get(mine.id);
    if (now) {
      const merged = mergeStop(was?.value, mine, now.value, open);
      kept.set(mine.id, merged.stop);
      conflicts.push(...merged.conflicts);
      tookTheirs ||= merged.took;
    } else if (!was || changedSince(was, mine)) {
      // New here, or removed elsewhere while it was being edited here: keep the work.
      kept.set(mine.id, mine);
    } else {
      tookTheirs = true;
    }
  }
  for (const theirs of server.stops) {
    const { id } = theirs.value;
    if (kept.has(id) || draft.stops.some((s) => s.id === id)) continue;
    const was = baseById.get(id);
    // Removed here and untouched there: stays removed. Otherwise it is new or newer: show it.
    if (was && !changedSince(was, theirs.value)) continue;
    kept.set(id, theirs.value);
    tookTheirs = true;
  }

  const isKept = (id: string) => kept.has(id);
  const order = mergeOrder(savedIds(base), ids(draft.stops).filter(isKept), savedIds(server).filter(isKept));
  const stops = order.flatMap((id) => kept.get(id) ?? []);
  if (common(ids(draft.stops), ids(stops)).join() !== common(ids(stops), ids(draft.stops)).join()) tookTheirs = true;
  return { draft: { hunt: hunt.hunt, stops }, conflicts, tookTheirs };
}

