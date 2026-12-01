import { describe, expect, it, vi } from "vitest";
import { installDouble } from "@/__tests__/support/supabase-double";

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});

import {
  buildSocialTies,
  codeFor,
  generateSocialEventsExport,
  generateSocialTiesExport,
  NON_PARTICIPANT,
  SOCIAL_EVENT_HEADERS,
  socialEventEnds,
} from "@/lib/services/social-export";
import { enrollmentsByDay, localDate, waveCounts } from "@/lib/services/research-pulse";
import { isPerSecondRateLimit, rateLimitBackoffMs } from "@/lib/services/email";
import { instant, twoWaveConfig } from "@/lib/research/qualtrics";

const enrolled = (user_id: string, participant_code: string, withdrawn_at: string | null = null) => ({
  study_id: "st1",
  user_id,
  participant_code,
  enrolled_at: "2026-11-30T15:00:00.000Z",
  withdrawn_at,
  mid_survey: null,
  peou_block: null,
});

describe("socialEventEnds", () => {
  const ev = (event_type: string, user_id: string, payload: unknown) => ({
    event_type,
    user_id,
    payload,
    created_at: "2026-12-07T16:00:00.000Z",
  });

  it("points follows from follower to followee", () => {
    expect(socialEventEnds(ev("follow_added", "a", { followee_id: "b" }))).toEqual({ from: "a", to: "b", detail: "" });
    expect(
      socialEventEnds(ev("follow_removed", "b", { follower_id: "a", followee_id: "b", removed_by: "followee" }))
    ).toEqual({ from: "a", to: "b", detail: "followee" });
  });

  it("points crew ties from member to recruiter", () => {
    expect(socialEventEnds(ev("referral_redeemed", "m", { recruiter_id: "r", code: "X" }))).toEqual({
      from: "m",
      to: "r",
      detail: "",
    });
    expect(socialEventEnds(ev("crew_audience_approved", "r", { minion_id: "m" }))).toEqual({ from: "m", to: "r", detail: "" });
  });

  it("ignores unknown event types and survives empty payloads", () => {
    expect(socialEventEnds(ev("screen_view", "a", {}))).toBeNull();
    expect(socialEventEnds(ev("follow_added", "a", null))).toEqual({ from: "a", to: null, detail: "" });
  });
});

describe("codeFor", () => {
  it("never writes a raw user id", () => {
    const codes = new Map([["u1", "FM-AAAAAA"]]);
    expect(codeFor(codes, "u1")).toBe("FM-AAAAAA");
    expect(codeFor(codes, "stranger")).toBe(NON_PARTICIPANT);
    expect(codeFor(codes, null)).toBe("");
  });
});

describe("generateSocialEventsExport", () => {
  it("exports follow and crew events by Study ID, without raw ids or withdrawn people", async () => {
    installDouble({
      study_enrollments: [enrolled("u1", "FM-AAAAAA"), enrolled("u2", "FM-BBBBBB"), enrolled("u3", "FM-WDRAWN", "2026-12-01T00:00:00.000Z")],
      behavioral_events: [
        { id: "e1", user_id: "u1", event_type: "follow_added", payload: { followee_id: "u2" }, created_at: "2026-12-07T16:00:00.000Z" },
        { id: "e2", user_id: "u1", event_type: "follow_added", payload: { followee_id: "outsider" }, created_at: "2026-12-07T16:01:00.000Z" },
        { id: "e3", user_id: "u1", event_type: "follow_added", payload: { followee_id: "u2" }, created_at: "2026-11-01T00:00:00.000Z" },
        { id: "e4", user_id: "u3", event_type: "follow_added", payload: { followee_id: "u1" }, created_at: "2026-12-07T16:02:00.000Z" },
        { id: "e5", user_id: "u1", event_type: "screen_view", payload: {}, created_at: "2026-12-07T16:03:00.000Z" },
      ],
    });
    const csv = await generateSocialEventsExport({ studyId: "st1", format: "csv" });
    const lines = csv.split("\n");
    expect(lines[0]).toBe(SOCIAL_EVENT_HEADERS.join(","));
    expect(lines.slice(1)).toEqual([
      "FM-AAAAAA,2026-12-07T16:00:00.000Z,7.0417,follow_added,FM-AAAAAA,FM-BBBBBB,",
      `FM-AAAAAA,2026-12-07T16:01:00.000Z,7.0424,follow_added,FM-AAAAAA,${NON_PARTICIPANT},`,
    ]);
    expect(csv).not.toContain("u1");
    expect(csv).not.toContain("outsider");
    expect(csv).not.toContain("FM-WDRAWN");
  });
});

describe("social ties", () => {
  it("dedupes a tie seen from both ends and keeps crew approval", () => {
    const codes = new Map([
      ["u1", "FM-AAAAAA"],
      ["u2", "FM-BBBBBB"],
    ]);
    const follow = { id: "f1", follower_id: "u1", followee_id: "u2", created_at: "2026-12-07T16:00:00.000Z" };
    const crew = {
      id: "c1",
      minion_id: "u2",
      recruiter_id: "u1",
      created_at: "2026-12-08T16:00:00.000Z",
      audience_approved_at: "2026-12-08T17:00:00.000Z",
    };
    const csv = buildSocialTies(codes, [follow, follow], [crew, crew], { studyId: "st1", format: "csv" });
    expect(csv.split("\n")).toEqual([
      "tie_type,from_participant,to_participant,created_at,audience_approved_at",
      "follow,FM-AAAAAA,FM-BBBBBB,2026-12-07T16:00:00.000Z,",
      "crew,FM-BBBBBB,FM-AAAAAA,2026-12-08T16:00:00.000Z,2026-12-08T17:00:00.000Z",
    ]);
  });

  it("reads follows and crew links from the database", async () => {
    installDouble({
      study_enrollments: [enrolled("u1", "FM-AAAAAA"), enrolled("u2", "FM-BBBBBB")],
      player_follows: [{ id: "f1", follower_id: "u1", followee_id: "u2", created_at: "2026-12-07T16:00:00.000Z" }],
      minion_links: [
        { id: "c1", minion_id: "u2", recruiter_id: "x", created_at: "2026-12-08T16:00:00.000Z", audience_approved_at: "2026-12-08T18:00:00.000Z" },
      ],
    });
    const csv = await generateSocialTiesExport({ studyId: "st1", format: "csv" });
    expect(csv).toContain("follow,FM-AAAAAA,FM-BBBBBB");
    // A non-participant recruiter's approval is their action: blanked.
    expect(csv).toContain(`crew,FM-BBBBBB,${NON_PARTICIPANT},2026-12-08T16:00:00.000Z,\n`.trimEnd());
    expect(csv).not.toContain("2026-12-08T18:00:00.000Z");
    expect(csv.split("\n")).toHaveLength(3);
  });

  it("leaves out ties made by non-participants or before enrolling", () => {
    const codes = new Map([["u1", "FM-AAAAAA"]]);
    const enrolledAt = new Map([["u1", "2026-11-30T15:00:00.000Z"]]);
    const csv = buildSocialTies(
      codes,
      [
        { id: "f1", follower_id: "outsider", followee_id: "u1", created_at: "2026-12-07T16:00:00.000Z" },
        { id: "f2", follower_id: "u1", followee_id: "outsider", created_at: "2026-11-20T16:00:00.000Z" },
      ],
      [{ id: "c1", minion_id: "outsider", recruiter_id: "u1", created_at: "2026-12-07T16:00:00.000Z", audience_approved_at: null }],
      { studyId: "st1", format: "csv" },
      enrolledAt
    );
    expect(csv).toBe("");
  });
});

describe("study pulse helpers", () => {
  it("dates enrollments in Mountain time", () => {
    // 05:00 UTC on Dec 1 is 22:00 MST on Nov 30.
    expect(localDate("2026-12-01T05:00:00.000Z")).toBe("2026-11-30");
  });

  it("zero-fills the last N days, oldest first", () => {
    const now = Date.parse("2026-12-02T18:00:00.000Z");
    const days = enrollmentsByDay(["2026-12-01T05:00:00.000Z", "2026-12-02T16:00:00.000Z", "2026-12-02T17:00:00.000Z"], now, 3);
    expect(days).toEqual([
      { date: "2026-11-30", count: 1 },
      { date: "2026-12-01", count: 0 },
      { date: "2026-12-02", count: 2 },
    ]);
  });

  it("counts distinct participants per wave, only among the enrolled", () => {
    const plans = new Map([
      ["u1", ["START", "END"] as const],
      ["u2", ["START", "END"] as const],
      ["u3", ["T0", "T1", "MID", "T2"] as const],
    ]);
    const launches = [
      { user_id: "u1", wave: "START", action: "launched" },
      { user_id: "u1", wave: "START", action: "launched" },
      { user_id: "u1", wave: "START", action: "marked_done" },
      { user_id: "u2", wave: "START", action: "launched" },
      { user_id: "gone", wave: "START", action: "launched" },
    ];
    expect(waveCounts(plans, launches, ["START", "END"])).toEqual([
      { wave: "START", assigned: 2, launched: 2, markedDone: 1 },
      { wave: "END", assigned: 2, launched: 0, markedDone: 0 },
    ]);
  });

  it("counts MIDWEEK apart from the pilot's MID", () => {
    const plans = new Map([
      ["u1", ["START", "MIDWEEK", "END"] as const],
      ["u3", ["T0", "T1", "MID", "T2"] as const],
    ]);
    const launches = [
      { user_id: "u1", wave: "MIDWEEK", action: "launched" },
      { user_id: "u1", wave: "MIDWEEK", action: "marked_done" },
      { user_id: "u3", wave: "MID", action: "launched" },
    ];
    expect(waveCounts(plans, launches, ["START", "MIDWEEK", "END"])).toEqual([
      { wave: "START", assigned: 1, launched: 0, markedDone: 0 },
      { wave: "MIDWEEK", assigned: 1, launched: 1, markedDone: 1 },
      { wave: "END", assigned: 1, launched: 0, markedDone: 0 },
    ]);
  });
});

describe("email rate-limit retry", () => {
  it("retries Resend's per-second limit but not quota errors", () => {
    expect(isPerSecondRateLimit({ name: "rate_limit_exceeded", message: "Too many requests" })).toBe(true);
    expect(isPerSecondRateLimit({ name: "rate_limit_exceeded", message: "You have reached your daily email sending quota" })).toBe(false);
    expect(isPerSecondRateLimit({ name: "daily_quota_exceeded", message: "quota" })).toBe(false);
    expect(isPerSecondRateLimit({ name: "validation_error", message: "bad from" })).toBe(false);
  });

  it("backs off with full jitter, about 3 s at most over both retries", () => {
    expect(rateLimitBackoffMs(0, () => 0)).toBe(250);
    expect(rateLimitBackoffMs(0, () => 1)).toBe(1000);
    expect(rateLimitBackoffMs(1, () => 1)).toBe(2000);
    expect(rateLimitBackoffMs(0, () => 1) + rateLimitBackoffMs(1, () => 1)).toBeLessThanOrEqual(3000);
  });
});

describe("Qualtrics env instants", () => {
  const ms = Date.parse("2026-11-30T07:00:00.000Z");

  it("tolerates pasted whitespace and quotes", () => {
    expect(instant("2026-11-30T00:00:00-07:00")).toBe(ms);
    expect(instant("2026-11-30T00:00:00-07:00\n")).toBe(ms);
    expect(instant(' "2026-11-30T00:00:00-07:00" ')).toBe(ms);
    expect(instant("2026-11-30T07:00:00Z")).toBe(ms);
  });

  it("refuses a value with no offset instead of reading it as UTC", () => {
    expect(instant("2026-11-30T00:00:00")).toBeNull();
    expect(instant("2026-11-30")).toBeNull();
    expect(instant("")).toBeNull();
    expect(instant(undefined)).toBeNull();
  });

  it("reads quoted survey ids", () => {
    const cfg = twoWaveConfig({
      QUALTRICS_TWO_WAVE_FROM: "2026-11-24T12:00:00-07:00",
      QUALTRICS_START_SURVEY_ID: '"SV_abcdefgh12"',
      QUALTRICS_END_SURVEY_ID: " SV_zyxwvuts98\n",
    });
    expect(cfg?.startSurveyId).toBe("SV_abcdefgh12");
    expect(cfg?.endSurveyId).toBe("SV_zyxwvuts98");
  });
});
