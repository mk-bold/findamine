import { describe, it, expect, vi, beforeEach } from "vitest";

const { logClientEvent, flushClientEvents } = vi.hoisted(() => ({
  logClientEvent: vi.fn(() => Promise.resolve()),
  flushClientEvents: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/telemetry/client-events", () => ({ logClientEvent, flushClientEvents }));

import {
  TOUR_EVENT_NAMES,
  TOUR_EVENT_TYPE,
  logTourEvent,
  logTourEventNow,
  newTourRun,
  parseTourRun,
  readTourRun,
  runForUser,
  saveTourRun,
  tourPayload,
  withViewedStep,
} from "@/lib/onboarding/tour-tracking";
import { summarizeTour, TOUR_COLUMN_HEADERS, type TourEventLite } from "@/lib/services/tour-export";
import { toEventRow } from "@/lib/telemetry/event-row";
import { APP_EVENT_TYPES } from "@/lib/services/pilot-export";
import { PRIVACY_STEP } from "@/lib/onboarding/steps";
import { CATEGORIES } from "@/lib/utils/privacy";

const at = { index: 2, id: "explore", total: 8 };

describe("tour runs", () => {
  it("starts empty with the given id and replay flag", () => {
    expect(newTourRun(true, "u1", () => "r1")).toEqual({ id: "r1", userId: "u1", replay: true, viewed: [] });
  });

  it("records each step once without mutating the run", () => {
    const run = newTourRun(false, "u1", () => "r1");
    const a = withViewedStep(run, "welcome");
    const b = withViewedStep(a, "home");
    expect(run.viewed).toEqual([]);
    expect(b.viewed).toEqual(["welcome", "home"]);
    expect(withViewedStep(b, "welcome")).toBe(b);
  });

  it("parses stored runs and rejects junk", () => {
    expect(parseTourRun(JSON.stringify({ id: "r1", userId: "u1", replay: true, viewed: ["a", 3, "b"] }))).toEqual({
      id: "r1",
      userId: "u1",
      replay: true,
      viewed: ["a", "b"],
    });
    expect(parseTourRun(null)).toBeNull();
    expect(parseTourRun("{not json")).toBeNull();
    expect(parseTourRun(JSON.stringify({ viewed: [] }))).toBeNull();
    expect(parseTourRun(JSON.stringify({ id: "r1" }))).toEqual({ id: "r1", userId: null, replay: false, viewed: [] });
  });
});

describe("tour runs on a shared device", () => {
  it("resumes a stored run only for the account that started it", () => {
    const run = newTourRun(false, "u1", () => "r1");
    expect(runForUser(run, "u1")).toBe(run);
    expect(runForUser(run, "u2")).toBeNull();
  });

  it("never resumes a run with no recorded user, or for an unknown user", () => {
    expect(runForUser(newTourRun(false, null, () => "r1"), "u1")).toBeNull();
    expect(runForUser(newTourRun(false, "u1", () => "r1"), null)).toBeNull();
    expect(runForUser(null, "u1")).toBeNull();
  });

  it("reads sessionStorage per account: another user starts fresh", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    try {
      const run = withViewedStep(newTourRun(false, "u1", () => "r1"), "welcome");
      saveTourRun(run);
      expect(readTourRun("u1")).toEqual(run);
      expect(readTourRun("u2")).toBeNull();
      expect(readTourRun(null)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never sends the user id in an event payload", () => {
    expect(tourPayload(newTourRun(false, "u1", () => "r1"), at)).not.toHaveProperty("userId");
    expect(JSON.stringify(tourPayload(newTourRun(false, "u1", () => "r1"), at))).not.toContain("u1");
  });
});

describe("tour event payloads", () => {
  it("carries the run, the step and how many steps were seen", () => {
    const run = withViewedStep(withViewedStep(newTourRun(false, "u1", () => "r1"), "welcome"), "home");
    expect(tourPayload(run, at)).toEqual({
      run_id: "r1",
      replay: false,
      step_index: 2,
      step_id: "explore",
      total_steps: 8,
      steps_viewed: 2,
    });
  });

  it("adds the skip method or away/resume reason only when given", () => {
    const run = newTourRun(true, "u1", () => "r1");
    expect(tourPayload(run, at, { method: "escape" })).toMatchObject({ method: "escape" });
    expect(tourPayload(run, at, { reason: "hidden" })).toMatchObject({ reason: "hidden" });
    expect(tourPayload(run, at)).not.toHaveProperty("reason");
    expect(tourPayload(run, at)).not.toHaveProperty("method");
  });

  it("holds no free text: only ids, numbers and fixed words", () => {
    const payload = tourPayload(newTourRun(false, "u1", () => "r1"), at, { reason: "page_hide" });
    for (const v of Object.values(payload)) {
      expect(["string", "number", "boolean"]).toContain(typeof v);
      if (typeof v === "string") expect(v).toMatch(/^[\w-]+$/);
    }
  });
});

describe("tour events through the telemetry pipeline", () => {
  beforeEach(() => {
    logClientEvent.mockClear();
    flushClientEvents.mockClear();
  });

  it("logs under the tour event type", async () => {
    await logTourEvent("tour_started", { run_id: "r1" });
    expect(logClientEvent).toHaveBeenCalledWith("tour", "tour_started", { run_id: "r1" });
  });

  it("flushes with keepalive right after an abandon is queued", async () => {
    logTourEventNow("tour_abandoned", { run_id: "r1" });
    await vi.waitFor(() => expect(flushClientEvents).toHaveBeenCalledWith(true));
    expect(logClientEvent).toHaveBeenCalledWith("tour", "tour_abandoned", { run_id: "r1" });
  });

  it("is accepted by events/batch and every name passes its envelope check", () => {
    for (const name of TOUR_EVENT_NAMES) {
      const row = toEventRow("u1", {
        event_type: TOUR_EVENT_TYPE,
        event_name: name,
        payload: tourPayload(newTourRun(false, "u1", () => "r1"), at),
        client_ts: "2026-11-30T15:00:00.000Z",
      });
      expect(row?.event_type).toBe("tour");
      expect(row?.event_name).toBe(name);
      expect(row?.payload).toMatchObject({ step_id: "explore", client_ts: "2026-11-30T15:00:00.000Z" });
    }
  });

  it("is included in dataset=app_events", () => {
    expect(APP_EVENT_TYPES).toContain("tour");
  });
});

function ev(name: string, payload: Record<string, unknown>, ts: string): TourEventLite {
  // Same created_at for a whole batch, as one insert stamps it; client_ts orders.
  return { user_id: "u1", event_name: name, payload: { ...payload, client_ts: ts }, created_at: "2026-11-30T15:10:00Z" };
}
const step = (run: string, index: number, id: string, viewed: number) => ({
  run_id: run,
  step_index: index,
  step_id: id,
  total_steps: 8,
  steps_viewed: viewed,
});

describe("tour export columns", () => {
  it("lines up with its headers", () => {
    expect(summarizeTour([])).toHaveLength(TOUR_COLUMN_HEADERS.length);
  });

  it("reports none without tour events", () => {
    expect(summarizeTour([])).toEqual(["none", "", "", "", "", "", "0"]);
  });

  it("reports a completed run", () => {
    const events = [
      ev("tour_started", step("r1", 0, "welcome", 0), "2026-11-30T15:00:00Z"),
      ev("tour_step_viewed", step("r1", 0, "welcome", 1), "2026-11-30T15:00:01Z"),
      ev("tour_step_viewed", step("r1", 1, "home", 2), "2026-11-30T15:00:05Z"),
      ev("tour_step_viewed", step("r1", 7, "done", 3), "2026-11-30T15:00:09Z"),
      ev("tour_completed", step("r1", 7, "done", 3), "2026-11-30T15:00:12Z"),
    ];
    expect(summarizeTour(events)).toEqual(["completed", "done", "7", "3", "8", "0", "1"]);
  });

  it("reports where a skip happened, whatever order the batch came back in", () => {
    const events = [
      ev("tour_skipped", { ...step("r1", 1, "home", 2), method: "button" }, "2026-11-30T15:00:06Z"),
      ev("tour_step_viewed", step("r1", 1, "home", 2), "2026-11-30T15:00:05Z"),
      ev("tour_started", step("r1", 0, "welcome", 0), "2026-11-30T15:00:00Z"),
      ev("tour_step_viewed", step("r1", 0, "welcome", 1), "2026-11-30T15:00:01Z"),
    ];
    expect(summarizeTour(events)).toEqual(["skipped", "home", "1", "2", "8", "0", "1"]);
  });

  it("reports a run that was left and never finished as partial", () => {
    const events = [
      ev("tour_started", step("r1", 0, "welcome", 0), "2026-11-30T15:00:00Z"),
      ev("tour_step_viewed", step("r1", 0, "welcome", 1), "2026-11-30T15:00:01Z"),
      ev("tour_step_viewed", step("r1", 1, "home", 2), "2026-11-30T15:00:04Z"),
      ev("tour_abandoned", { ...step("r1", 1, "home", 2), reason: "hidden" }, "2026-11-30T15:00:08Z"),
    ];
    expect(summarizeTour(events)).toEqual(["partial", "home", "1", "2", "8", "1", "1"]);
  });

  it("describes the first run and only counts replays", () => {
    const events = [
      ev("tour_started", step("r1", 0, "welcome", 0), "2026-11-30T15:00:00Z"),
      ev("tour_step_viewed", step("r1", 0, "welcome", 1), "2026-11-30T15:00:01Z"),
      ev("tour_skipped", step("r1", 0, "welcome", 1), "2026-11-30T15:00:02Z"),
      ev("tour_started", { ...step("r2", 0, "welcome", 0), replay: true }, "2026-12-01T15:00:00Z"),
      ev("tour_completed", { ...step("r2", 7, "done", 8), replay: true }, "2026-12-01T15:05:00Z"),
    ];
    expect(summarizeTour(events)).toEqual(["skipped", "welcome", "0", "1", "8", "0", "2"]);
  });

  it("ignores events without a run id", () => {
    expect(summarizeTour([ev("tour_started", { step_id: "welcome" }, "2026-11-30T15:00:00Z")])[0]).toBe("none");
  });
});

describe("neutral privacy stop", () => {
  it("presents the screen as a whole, in plain words", () => {
    expect(PRIVACY_STEP.body).toBe(
      "This screen holds all of your privacy settings. They cover everything on your profile: who you are, how you're doing in the game, and who you're connected with. You don't need to do anything here now. You can find this screen under Profile whenever you want it."
    );
  });

  it("uses no arm's UI vocabulary: no category group names, no field labels", () => {
    // The groups only exist in the moderate arm; field labels only in the complex one.
    const body = PRIVACY_STEP.body;
    for (const cat of CATEGORIES) {
      expect(body).not.toContain(cat.label);
      for (const f of cat.fields) expect(body).not.toContain(f.label);
    }
  });

  it("stays free of nudges", () => {
    expect(PRIVACY_STEP.body.toLowerCase()).not.toMatch(
      /(should|recommend|protect|safe|risk|hide|share more|make sure|change|most people|keep)/
    );
  });
});
