import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { installDouble, daysAgo, type SupabaseDouble } from "@/__tests__/support/supabase-double";

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});

import { enrollParticipant } from "@/lib/services/enrollment";
import {
  getParticipantSurveys,
  isStudyRunning,
  notifyOpenSurveyWaves,
  notifyOpenWavesForUser,
} from "@/lib/services/qualtrics-surveys";

const STUDY = "study-1";
const D_DEFAULT = "dim-default";

function seed(users: Array<{ id: string; email?: string; metadata?: Record<string, unknown> }>): SupabaseDouble {
  const rows = users.map((u) => ({
    id: u.id,
    role: "adult",
    date_of_birth: "1990-01-01",
    email: u.email ?? `${u.id}@byu.edu`,
    school_id: null,
    metadata: u.metadata ?? {},
    profile_visibility: {},
    profile_visibility_overrides: {},
  }));
  return installDouble({
    treatment_studies: [{ id: STUDY, status: "active", auto_enroll: true, current_sample_size: 0 }],
    treatment_dimensions: [{ id: D_DEFAULT, name: "privacy_default", levels: ["public", "private"], is_active: true }],
    treatment_study_dimensions: [{ study_id: STUDY, dimension_id: D_DEFAULT, sort_order: 0, active_levels: null }],
    users: rows,
    user_profiles: rows.map((u) => ({ user_id: u.id, effective_band: "adult" })),
    consent_records: rows.map((u) => ({ user_id: u.id, consent_type: "research", granted: true, revoked_at: null })),
    survey_schedules: [],
  });
}

describe("pilot enrollment", () => {
  it("never enrolls demo or .invalid accounts, even with consent", async () => {
    const db = seed([
      { id: "demo", metadata: { demo_account: true } },
      { id: "qa", email: "lt-001@loadtest.invalid" },
      { id: "real" },
    ]);
    expect((await enrollParticipant("demo")).enrolled).toBe(false);
    expect((await enrollParticipant("qa")).enrolled).toBe(false);
    expect((await enrollParticipant("real")).enrolled).toBe(true);
    expect(db.table("study_enrollments").map((e) => e.user_id)).toEqual(["real"]);
  });

  it("splits MID and PEOU within one of 50/50 in every cell", async () => {
    const ids = Array.from({ length: 24 }, (_, i) => `u${i + 1}`);
    const db = seed(ids.map((id) => ({ id })));
    for (const id of ids) expect((await enrollParticipant(id)).enrolled).toBe(true);

    const byCell = new Map<string, Array<Record<string, unknown>>>();
    for (const e of db.table("study_enrollments")) {
      const key = String(e.cell_key);
      byCell.set(key, [...(byCell.get(key) ?? []), e]);
    }
    expect([...byCell.keys()].sort()).toEqual(["privacy_default=private", "privacy_default=public"]);
    for (const rows of byCell.values()) {
      for (const col of ["mid_survey", "peou_block"]) {
        const yes = rows.filter((r) => r[col] === true).length;
        expect(Math.abs(yes - (rows.length - yes))).toBeLessThanOrEqual(1);
      }
    }
  });
});

const GETAWAY = "43381cb6-b4de-4d17-b475-e29a398fe647";

describe("Qualtrics surveys against the Supabase double", () => {
  let db: SupabaseDouble;
  let firstViewAt: string;
  afterEach(() => {
    vi.useRealTimers();
  });
  beforeEach(() => {
    // Enrolled 2026-12-05: on the find rule (FIND_GATED_FROM is 2026-12-01).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-20T18:00:00.000Z"));
    firstViewAt = daysAgo(14);
    db = installDouble({
      treatment_studies: [{ id: STUDY, status: "active" }],
      study_enrollments: [
        { id: "e1", study_id: STUDY, user_id: "u1", participant_code: "FM-AAAAAA", enrolled_at: daysAgo(15), withdrawn_at: null, mid_survey: true, peou_block: true },
        { id: "e2", study_id: STUDY, user_id: "u2", participant_code: "FM-BBBBBB", enrolled_at: daysAgo(15), withdrawn_at: daysAgo(2), mid_survey: true, peou_block: false },
      ],
      privacy_events: [
        { id: "p0", user_id: "u1", event_type: "privacy_view", created_at: daysAgo(20) }, // before enrollment
        { id: "p1", user_id: "u1", event_type: "privacy_view", created_at: firstViewAt },
      ],
      qualtrics_launches: [
        { id: "q1", study_id: STUDY, user_id: "u1", wave: "T0", action: "marked_done", created_at: daysAgo(15) },
      ],
      // Survey 2 (MID) opens at the 3rd distinct find after enrolling.
      play_sessions: [
        { id: "s1", user_id: "u1", hunt_id: "first-hunt" },
        { id: "s2", user_id: "u2", hunt_id: "first-hunt" },
      ],
      find_completions: [
        { id: "f0", play_session_id: "s1", find_id: "fA", completed_at: daysAgo(20) }, // before enrollment: not counted
        { id: "f1", play_session_id: "s1", find_id: "fB", completed_at: daysAgo(14) },
        { id: "f2", play_session_id: "s1", find_id: "fB", completed_at: daysAgo(13) }, // replay: counted once
        { id: "f3", play_session_id: "s1", find_id: "fC", completed_at: daysAgo(12) },
        { id: "f4", play_session_id: "s1", find_id: "fD", completed_at: daysAgo(11) },
        { id: "f5", play_session_id: "s1", find_id: "fE", completed_at: null }, // arrived, not finished
        { id: "f6", play_session_id: "s2", find_id: "fB", completed_at: daysAgo(10) },
      ],
      notifications: [],
    });
  });

  it("opens Survey 2 at the third distinct find, and not before", async () => {
    db.table("find_completions").splice(
      db.table("find_completions").findIndex((r) => r.id === "f4"),
      1
    );
    const s = await getParticipantSurveys("u1");
    const by = Object.fromEntries((s?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.MID.status).toBe("not_yet");
  });

  it("gives a participant their Study ID and which surveys are open", async () => {
    const s = await getParticipantSurveys("u1");
    expect(s?.participantCode).toBe("FM-AAAAAA");
    const by = Object.fromEntries((s?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.T0.status).toBe("done");
    expect(by.T1.status).toBe("open");
    expect(by.T1.opensAt).toBe(firstViewAt); // first view after enrollment, not the earlier one
    expect(by.MID.status).toBe("open");
    // Third distinct find after enrolling (fB, fC, fD); fA predates enrollment.
    const f4 = db.table("find_completions").find((r) => r.id === "f4")!;
    expect(by.MID.opensAt).toBe(new Date(String(f4.completed_at)).toISOString());
    expect(by.T2.status).toBe("not_yet"); // 3 finds, not 6, and day 15 < day 28
  });

  it("returns nothing for a withdrawn participant or a non-participant", async () => {
    expect(await getParticipantSurveys("u2")).toBeNull();
    expect(await getParticipantSurveys("nobody")).toBeNull();
  });

  it("announces a survey the moment it opens, once, without waiting for the daily job", async () => {
    const s = await getParticipantSurveys("u1");
    expect(await notifyOpenWavesForUser("u1", s!.waves)).toBe(2); // T1 + Survey 2
    expect(await notifyOpenWavesForUser("u1", s!.waves)).toBe(0); // deduped
    expect(await notifyOpenSurveyWaves()).toBe(0); // the daily job sees them as sent
    const titles = db.table("notifications").map((n) => n.title).sort();
    expect(titles).toEqual(["Check-in survey is ready", "First check-in is ready"]);
  });

  it("posts one bell item per open wave, once, and never to the withdrawn", async () => {
    expect(await notifyOpenSurveyWaves()).toBe(2); // T1 + MID for u1
    expect(await notifyOpenSurveyWaves()).toBe(0); // deduped
    const notes = db.table("notifications");
    expect(notes.every((n) => n.user_id === "u1" && n.type === "study_survey")).toBe(true);
    expect(notes.map((n) => n.title).sort()).toEqual(["Check-in survey is ready", "First check-in is ready"]);
  });

  it("opens Survey 3 at 6 finds only once 2 of them are in The Getaway", async () => {
    const finds = db.table("find_completions");
    finds.push(
      { id: "f7", play_session_id: "s1", find_id: "fF", completed_at: daysAgo(9) },
      { id: "f8", play_session_id: "s1", find_id: "fG", completed_at: daysAgo(8) },
      { id: "f9", play_session_id: "s1", find_id: "fH", completed_at: daysAgo(7) }
    );
    // 6 distinct finds, none in The Getaway: Survey 3 waits.
    let by = Object.fromEntries(((await getParticipantSurveys("u1"))?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.T2.status).toBe("not_yet");

    db.table("play_sessions").push({ id: "s3", user_id: "u1", hunt_id: GETAWAY });
    finds.push({ id: "g1", play_session_id: "s3", find_id: "gA", completed_at: daysAgo(3) });
    by = Object.fromEntries(((await getParticipantSurveys("u1"))?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.T2.status).toBe("not_yet"); // 7 finds, 1 in The Getaway

    finds.push({ id: "g2", play_session_id: "s3", find_id: "gB", completed_at: daysAgo(2) });
    const s = await getParticipantSurveys("u1");
    expect(s?.findGated).toBe(true);
    by = Object.fromEntries((s?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.T2.status).toBe("open");
    expect(by.T2.opensAt).toBe(daysAgo(2));
  });
});

describe("Qualtrics surveys for participants who enrolled before 2026-12-01", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  let early: SupabaseDouble;
  const installedTitles = () => early.table("notifications").map((n) => n.title);
  function seedEarly(now: string): SupabaseDouble {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(now));
    return (early = installDouble({
      treatment_studies: [{ id: STUDY, status: "active" }],
      study_enrollments: [
        { id: "e1", study_id: STUDY, user_id: "u1", participant_code: "FM-AAAAAA", enrolled_at: "2026-11-16T15:00:00.000Z", withdrawn_at: null, mid_survey: true, peou_block: false },
        { id: "e2", study_id: STUDY, user_id: "u2", participant_code: "FM-BBBBBB", enrolled_at: "2026-11-16T15:00:00.000Z", withdrawn_at: null, mid_survey: false, peou_block: false },
      ],
      privacy_events: [],
      qualtrics_launches: [],
      play_sessions: [
        { id: "s1", user_id: "u1", hunt_id: "first-hunt" },
        { id: "s2", user_id: "u2", hunt_id: "first-hunt" },
      ],
      // Six finds each, well before day 14: they no longer open anything.
      find_completions: ["a", "b", "c", "d", "e", "f"].flatMap((f, i) => [
        { id: `x${f}`, play_session_id: "s1", find_id: f, completed_at: `2026-11-1${7 + (i % 3)}T16:0${i}:00.000Z` },
        { id: `y${f}`, play_session_id: "s2", find_id: f, completed_at: `2026-11-1${7 + (i % 3)}T16:0${i}:00.000Z` },
      ]),
      notifications: [],
    }));
  }

  it("keeps the day schedule: Week 2 check-in on day 14 for the mid_survey half, end survey on day 28", async () => {
    seedEarly("2026-11-29T18:00:00.000Z"); // day 13
    let s = await getParticipantSurveys("u1");
    expect(s?.findGated).toBe(false);
    let by = Object.fromEntries((s?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.MID.title).toBe("Week 2 check-in");
    expect(by.MID.status).toBe("not_yet");
    expect(by.MID.opensAt).toBe("2026-11-30T15:00:00.000Z");
    expect(by.T2.status).toBe("not_yet");
    expect(by.T2.opensAt).toBe("2026-12-14T15:00:00.000Z");

    vi.setSystemTime(Date.parse("2026-12-03T18:00:00.000Z")); // day 17
    s = await getParticipantSurveys("u1");
    by = Object.fromEntries((s?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.MID.status).toBe("open");
    expect(by.T2.status).toBe("not_yet");
  });

  it("does not give MID to the other half", async () => {
    seedEarly("2026-12-03T18:00:00.000Z");
    const s = await getParticipantSurveys("u2");
    const by = Object.fromEntries((s?.waves ?? []).map((w) => [w.wave, w]));
    expect(by.MID.status).toBe("not_assigned");
    expect(by.MID.url).toBeNull();
    await notifyOpenWavesForUser("u2", s!.waves);
    // Only the start-of-study survey is announced: nothing for MID or T2.
    expect(installedTitles()).toEqual(["Start-of-study survey is ready"]);
  });
});

describe("study running flag (hides the /debrief link in Settings)", () => {
  it("is true while a study is active and false once none is", async () => {
    installDouble({ treatment_studies: [{ id: STUDY, status: "active" }] });
    expect(await isStudyRunning()).toBe(true);
    installDouble({ treatment_studies: [{ id: STUDY, status: "completed" }] });
    expect(await isStudyRunning()).toBe(false);
  });
});
