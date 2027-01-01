import type { Draft, HuntFields, PartName, Stop, StopParts } from "./types";
import { newStop } from "./parts";

/** Every change the workspace can make to a draft. Each returns a new draft, or the same one when nothing changes. */

export function setHunt(draft: Draft, change: Partial<HuntFields>): Draft {
  return { ...draft, hunt: { ...draft.hunt, ...change } };
}

export function setPart<K extends PartName>(draft: Draft, stopId: string, name: K, change: Partial<StopParts[K]>): Draft {
  return {
    ...draft,
    stops: draft.stops.map((s) => (s.id === stopId ? { ...s, [name]: { ...s[name], ...change } } : s)),
  };
}

/** Moving the pin drops the address and map id that belonged to the old spot. */
export function movePin(draft: Draft, stopId: string, lat: number, lng: number): Draft {
  const stop = draft.stops.find((s) => s.id === stopId);
  if (!stop) return draft;
  const extra = Object.fromEntries(Object.entries(stop.place.extra).filter(([k]) => k !== "address" && k !== "place_id"));
  return setPart(draft, stopId, "place", { lat, lng, extra });
}

export function addStop(draft: Draft, id: string, at: { lat: number | null; lng: number | null; name?: string }): Draft {
  return { ...draft, stops: [...draft.stops, newStop(id, at.lat, at.lng, at.name)] };
}

/** About 25 metres, so the copy's pin can be seen and grabbed. */
const COPY_OFFSET_DEGREES = 0.00022;

export function duplicateStop(draft: Draft, stopId: string, newId: string): Draft {
  const at = draft.stops.findIndex((s) => s.id === stopId);
  if (at < 0) return draft;
  const source = draft.stops[at];
  const { lat, lng } = source.place;
  const copy: Stop = {
    ...source,
    id: newId,
    place: {
      ...source.place,
      lat: lat === null ? null : lat - COPY_OFFSET_DEGREES,
      lng: lng === null ? null : lng + COPY_OFFSET_DEGREES,
    },
  };
  return { ...draft, stops: [...draft.stops.slice(0, at + 1), copy, ...draft.stops.slice(at + 1)] };
}

export function removeStop(draft: Draft, stopId: string): Draft {
  return { ...draft, stops: draft.stops.filter((s) => s.id !== stopId) };
}

export function moveStop(draft: Draft, stopId: string, to: number): Draft {
  const from = draft.stops.findIndex((s) => s.id === stopId);
  if (from < 0 || to < 0 || to >= draft.stops.length || from === to) return draft;
  const rest = draft.stops.filter((s) => s.id !== stopId);
  return { ...draft, stops: [...rest.slice(0, to), draft.stops[from], ...rest.slice(to)] };
}
