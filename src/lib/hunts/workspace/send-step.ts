import { readClueOrders, withClueDelivery } from "@/lib/play/clue-delivery";
import { withNavigationHelp } from "@/lib/play/navigation-help";
import type { ApiResult, ContentTable, WorkspaceApi } from "./api";
import { partPayload } from "./parts";
import type { SaveStep } from "./plan-save";
import type { HuntFieldName, HuntFields, SavedHunt, SavedStop, Stop } from "./types";

/** Sends one step and answers with what the server now holds. */

type Row = Record<string, unknown>;

/** Ids of rows made in this session, by what they contain. Rows are never edited, so an equal value can use the same one. */
export type RowCache = Map<string, string>;

function huntChange(saved: SavedHunt, hunt: HuntFields, field: HuntFieldName): Row {
  switch (field) {
    case "title":
      return { title: hunt.title.trim() };
    case "description":
      return { description: hunt.description.trim() || null };
    case "audience":
      return { target_audience: hunt.audience };
    case "playMode":
      return { play_mode: hunt.playMode };
    case "identityMode":
      return { identity_mode: hunt.identityMode };
    case "minutes":
      return { estimated_duration_min: hunt.minutes };
    case "clueDelivery":
      return { metadata: withClueDelivery(saved.metadata, hunt.clueDelivery, readClueOrders(saved.metadata)) };
    case "navigationHelp":
      return { metadata: withNavigationHelp(saved.metadata, hunt.navigationHelp) };
  }
}

async function rowId(api: WorkspaceApi, cache: RowCache, table: ContentTable, row: Row): Promise<ApiResult<string>> {
  const key = `${table}:${JSON.stringify(row)}`;
  const known = cache.get(key);
  if (known) return { ok: true, value: known };
  const made = await api.createRow(table, row);
  if (made.ok) cache.set(key, made.value);
  return made;
}

/** What to write on the stop so it points at the changed part. A shared row is replaced, never edited. */
async function stopChange(
  api: WorkspaceApi,
  cache: RowCache,
  step: Extract<SaveStep, { kind: "part" }>
): Promise<ApiResult<Row>> {
  const { part, stop, saved } = step;
  const payload = partPayload(part, stop[part]);
  if (part === "clue") return { ok: true, value: payload ?? {} };
  if (part === "place") {
    const made = await rowId(api, cache, "locations", payload ?? {});
    if (!made.ok) return made;
    const moved = stop.place.lat !== saved.value.place.lat || stop.place.lng !== saved.value.place.lng;
    // Moving a placeholder pin from the AI builder is what marks it as placed.
    const placed = moved && saved.metadata.needs_placement === true;
    return { ok: true, value: { location_id: made.value, ...(placed ? { metadata: { ...saved.metadata, needs_placement: false } } : {}) } };
  }
  const [table, column] = part === "challenge" ? (["tasks", "task_id"] as const) : (["primers", "primer_id"] as const);
  if (!payload) return { ok: true, value: { [column]: null } };
  if (typeof payload.library === "string") return { ok: true, value: { [column]: payload.library } };
  const made = await rowId(api, cache, table, payload);
  return made.ok ? { ok: true, value: { [column]: made.value } } : made;
}

const withStop = (saved: SavedHunt, stop: SavedStop): SavedHunt => ({
  ...saved,
  stops: saved.stops.map((s) => (s.value.id === stop.value.id ? stop : s)),
});

export async function sendStep(
  api: WorkspaceApi,
  cache: RowCache,
  saved: SavedHunt,
  hunt: HuntFields,
  step: SaveStep
): Promise<ApiResult<SavedHunt>> {
  switch (step.kind) {
    case "hunt": {
      const changes = Object.assign({}, ...step.fields.map((f) => huntChange(saved, hunt, f))) as Row;
      const sent = await api.updateHunt(saved.version, changes);
      if (!sent.ok) return sent;
      const fields = Object.fromEntries(step.fields.map((f) => [f, hunt[f]]));
      return { ok: true, value: { ...saved, version: sent.value.version, metadata: sent.value.metadata, hunt: { ...saved.hunt, ...fields } } };
    }
    case "create": {
      const made = await api.createStop(step.stop.id);
      return made.ok ? { ok: true, value: { ...saved, stops: [...saved.stops, made.value] } } : made;
    }
    case "remove": {
      const { id } = step.stop.value;
      const gone = await api.removeStop(id, step.stop.version);
      return gone.ok ? { ok: true, value: { ...saved, stops: saved.stops.filter((s) => s.value.id !== id) } } : gone;
    }
    case "order": {
      const expected = saved.stops.map((s) => s.value.id);
      const moved = await api.reorder(step.order, expected);
      if (!moved.ok) return moved;
      const byId = new Map(saved.stops.map((s) => [s.value.id, s]));
      const stops = step.order.flatMap((id) => {
        const stop = byId.get(id);
        return stop ? [{ ...stop, version: moved.value[id] ?? stop.version }] : [];
      });
      return { ok: true, value: { ...saved, stops } };
    }
    case "part": {
      const change = await stopChange(api, cache, step);
      if (!change.ok) return change;
      const sent = await api.updateStop(step.stop.id, step.saved.version, change.value);
      if (!sent.ok) return sent;
      // The version matched, so only this part changed. Remember it as it was sent: the server may tidy text.
      const value: Stop = { ...step.saved.value, [step.part]: step.stop[step.part] };
      return { ok: true, value: withStop(saved, { ...sent.value, value }) };
    }
  }
}
