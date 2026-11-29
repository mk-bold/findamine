/**
 * Welcome-tour telemetry (study 2026-11-30): whether a participant starts,
 * completes, partly completes or skips the tour, and how far they got.
 *
 * Events go through the existing client telemetry pipeline
 * (lib/telemetry/client-events.ts -> POST /api/v1/events/batch ->
 * behavioral_events, event_type "tour"), so the same consent rule applies: the
 * server keeps them only for active, consented participants. Payloads hold
 * static step ids, counts and a random per-run id; never free text or anyone's
 * user id.
 *
 * A "run" is one pass through the tour in one tab. It survives a reload (the
 * tour resumes on the same step) and ends on finish or skip.
 */

import { flushClientEvents, logClientEvent } from "@/lib/telemetry/client-events";

export const TOUR_EVENT_TYPE = "tour" as const;

export const TOUR_EVENT_NAMES = [
  "tour_started",
  "tour_resumed",
  "tour_step_viewed",
  "tour_completed",
  "tour_skipped",
  "tour_abandoned",
] as const;
export type TourEventName = (typeof TOUR_EVENT_NAMES)[number];

/** Why the tour was left (abandoned) or picked up again (resumed). */
export type TourAwayReason = "hidden" | "page_hide";
export type TourResumeReason = "reload" | "foreground";
export type TourSkipMethod = "button" | "escape";

export interface TourRun {
  id: string;
  /** Started from "Run welcome tutorial again" rather than first login. */
  replay: boolean;
  /** Distinct step ids seen in this run, in first-seen order. */
  viewed: string[];
}

export interface TourPosition {
  index: number;
  id: string;
  total: number;
}

const RUN_STORAGE_KEY = "findamine:tour-run";

function newRunId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** A fresh run. Pure given `makeId`. */
export function newTourRun(replay: boolean, makeId: () => string = newRunId): TourRun {
  return { id: makeId(), replay, viewed: [] };
}

/** The run with `stepId` recorded as seen (a new object; unchanged if already seen). Pure. */
export function withViewedStep(run: TourRun, stepId: string): TourRun {
  return run.viewed.includes(stepId) ? run : { ...run, viewed: [...run.viewed, stepId] };
}

/** Parse a stored run, or null if missing / malformed. Pure. */
export function parseTourRun(raw: string | null): TourRun | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<TourRun>;
    if (typeof v.id !== "string" || !v.id) return null;
    const viewed = Array.isArray(v.viewed) ? v.viewed.filter((s): s is string => typeof s === "string") : [];
    return { id: v.id.slice(0, 64), replay: v.replay === true, viewed: viewed.slice(0, 50) };
  } catch {
    return null;
  }
}

export function readTourRun(): TourRun | null {
  try {
    return parseTourRun(sessionStorage.getItem(RUN_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveTourRun(run: TourRun | null): void {
  try {
    if (run === null) sessionStorage.removeItem(RUN_STORAGE_KEY);
    else sessionStorage.setItem(RUN_STORAGE_KEY, JSON.stringify(run));
  } catch {
    // Storage blocked: a reload starts a new run instead of resuming this one.
  }
}

export interface TourPayloadExtra {
  reason?: TourAwayReason | TourResumeReason;
  method?: TourSkipMethod;
}

/** Event payload for a run at a step. Pure. */
export function tourPayload(run: TourRun, at: TourPosition, extra: TourPayloadExtra = {}): Record<string, unknown> {
  return {
    run_id: run.id,
    replay: run.replay,
    step_index: at.index,
    step_id: at.id,
    total_steps: at.total,
    steps_viewed: run.viewed.length,
    ...(extra.reason ? { reason: extra.reason } : {}),
    ...(extra.method ? { method: extra.method } : {}),
  };
}

/** Queue one tour event. Never throws or rejects. */
export function logTourEvent(name: TourEventName, payload: Record<string, unknown>): Promise<void> {
  return logClientEvent(TOUR_EVENT_TYPE, name, payload);
}

/** Queue a tour event and send it at once (keepalive): the page is going away. */
export function logTourEventNow(name: TourEventName, payload: Record<string, unknown>): void {
  void logTourEvent(name, payload).then(() => flushClientEvents(true));
}
