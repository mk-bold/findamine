import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";
import { readIdempotencyKey, rememberAnswer, replayedAnswer, REMEMBERED_ANSWER_KEYS } from "@/lib/utils/idempotency";

/**
 * Server side of the offline outbox: an answer or a survey tap sent again
 * with the same Idempotency-Key (its first reply was lost on a weak signal)
 * is answered with the first result and never counted twice.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  surveys: null as null | { studyId: string; participantCode: string; findGated: boolean; waves: { wave: string; status: string }[] },
  recorded: [] as unknown[],
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({
  playLimiter: { check: async () => {} },
  generalLimiter: { check: async () => {} },
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/services/referral", () => ({ awardReferralPoints: async () => {} }));
vi.mock("@/lib/services/privacy-notice", () => ({ recordPrivacyNotice: async () => null }));
vi.mock("@/lib/services/gamification", () => ({
  updateStreak: async () => ({ current: 1, longest: 1, justBroke: false, badgesEarned: [] }),
  evaluateBadges: async () => [],
}));
vi.mock("@/lib/utils/run-after", () => ({ runAfter: (_name: string, fn: () => unknown) => void fn() }));
vi.mock("@/lib/services/qualtrics-surveys", () => ({
  getParticipantSurveys: async () => h.surveys,
  isStudyRunning: async () => true,
  notifyOpenWavesForUser: async () => 0,
  recordQualtricsAction: async (opts: unknown) => {
    h.recorded.push(opts);
  },
}));

import { POST as answer } from "@/app/api/v1/play/[huntId]/answer/route";
import { POST as surveyAction } from "@/app/api/v1/research/qualtrics/route";

const HUNT = "hunt-1";
const SESSION = "sess-1";
const FIND = "find-1";
const MIN = 60_000;
const NOW = Date.parse("2026-11-18T18:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const playParams = { params: Promise.resolve({ huntId: HUNT }) };

function seedPlay(huntMetadata: Row = {}): SupabaseDouble {
  return installDouble(
    {
      hunts: [{ id: HUNT, status: "published", review_status: "approved", identity_mode: "real_name", metadata: huntMetadata }],
      play_sessions: [
        { id: SESSION, hunt_id: HUNT, user_id: "u1", status: "active", started_at: ago(30 * MIN), total_score: 0, metadata: {} },
      ],
      tasks: [{ id: "task-1", challenge_type: "short_text", content: { correct_answer: "oak" } }],
      finds: [{ id: FIND, hunt_id: HUNT, task_id: "task-1", sort_order: 0, deleted_at: null }],
      find_completions: [
        {
          id: "comp-1",
          play_session_id: SESSION,
          find_id: FIND,
          started_at: ago(5 * MIN),
          arrived_at: ago(1 * MIN),
          completed_at: null,
          hints_used: 0,
          clue_hints_used: 0,
          metadata: {},
          created_at: ago(5 * MIN),
        },
      ],
    },
    { embeds: { finds: { tasks: { table: "tasks", localKey: "task_id" } } } }
  );
}

const submit = async (value: string, key?: string) => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers["Idempotency-Key"] = key;
  const res = await answer(
    new NextRequest("http://localhost:3000/answer", {
      method: "POST",
      headers,
      body: JSON.stringify({ find_id: FIND, answer: value }),
    }),
    playParams
  );
  return { status: res.status, body: await res.json() };
};

const KEY_A = "3f2c1a8e-0000-4000-8000-00000000000a";
const KEY_B = "3f2c1a8e-0000-4000-8000-00000000000b";

beforeEach(() => {
  h.user = { id: "u1", role: "adult" };
  h.recorded = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /play/[huntId]/answer with an Idempotency-Key", () => {
  it("answers a repeated wrong answer with the first result, without using another try", async () => {
    const db = seedPlay();
    const first = await submit("maple", KEY_A);
    expect(first.body).toMatchObject({ attempt: 1, can_retry: true, is_complete: false });

    const repeat = await submit("maple", KEY_A);
    expect(repeat.status).toBe(200);
    expect(repeat.body).toMatchObject({ attempt: 1, can_retry: true, is_complete: false, replayed: true });
    expect(repeat.body.feedback).toEqual(first.body.feedback);
    expect((db.table("find_completions")[0].metadata as Row).attempt_count).toBe(1);
    expect(db.table("answer_feedback")).toHaveLength(1);
  });

  it("answers a repeated correct answer with its score instead of 'Already completed', and adds no points twice", async () => {
    const db = seedPlay();
    const first = await submit("oak", KEY_A);
    expect(first.body).toMatchObject({ is_complete: true, attempt: 1 });
    expect(db.table("points_ledger")).toHaveLength(1);

    const repeat = await submit("oak", KEY_A);
    expect(repeat.status).toBe(200);
    expect(repeat.body).toMatchObject({ is_complete: true, score: first.body.score, replayed: true, badges_earned: [] });
    expect(db.table("points_ledger")).toHaveLength(1);
  });

  it("grades a different key as a new try", async () => {
    const db = seedPlay();
    await submit("maple", KEY_A);
    const second = await submit("birch", KEY_B);
    expect(second.body).toMatchObject({ attempt: 2 });
    expect(second.body.replayed).toBeUndefined();
    expect((db.table("find_completions")[0].metadata as Row).attempt_count).toBe(2);
  });

  it("works as before without a key", async () => {
    const db = seedPlay();
    await submit("maple");
    const second = await submit("maple");
    expect(second.body).toMatchObject({ attempt: 2 });
    expect((db.table("find_completions")[0].metadata as Row).client_answers).toBeUndefined();
    const done = await submit("oak");
    expect(done.body.is_complete).toBe(true);
    expect((await submit("oak")).status).toBe(409);
  });
});

describe("idempotency helpers", () => {
  it("reads a well-formed key from the header, else from client_id", () => {
    expect(readIdempotencyKey(new Headers({ "Idempotency-Key": KEY_A }), {})).toBe(KEY_A);
    expect(readIdempotencyKey(new Headers(), { client_id: KEY_B })).toBe(KEY_B);
    expect(readIdempotencyKey(new Headers({ "Idempotency-Key": "short" }), {})).toBeNull();
    expect(readIdempotencyKey(new Headers({ "Idempotency-Key": "a b c d e f g h" }), {})).toBeNull();
    expect(readIdempotencyKey(new Headers(), null)).toBeNull();
  });

  it("remembers the last few keys only", () => {
    let meta: Row = {};
    for (let i = 0; i < REMEMBERED_ANSWER_KEYS + 2; i++) {
      meta = { client_answers: rememberAnswer(meta, `key-0000-${i}`, { attempt: i }) };
    }
    expect((meta.client_answers as unknown[]).length).toBe(REMEMBERED_ANSWER_KEYS);
    expect(replayedAnswer(meta, "key-0000-0")).toBeNull();
    expect(replayedAnswer(meta, `key-0000-${REMEMBERED_ANSWER_KEYS + 1}`)).toEqual({ attempt: REMEMBERED_ANSWER_KEYS + 1 });
    expect(replayedAnswer(meta, null)).toBeNull();
  });
});

describe("POST /research/qualtrics repeated taps", () => {
  const post = async (action: string) => {
    const res = await surveyAction(
      new NextRequest("http://localhost:3000/api/v1/research/qualtrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wave: "T1", action }),
      })
    );
    return { status: res.status, body: await res.json() };
  };
  const surveysWith = (status: string) => ({
    studyId: "study-1",
    participantCode: "P-TEST",
    findGated: true,
    waves: [{ wave: "T1", status }],
  });

  it("records marked_done on an open survey", async () => {
    h.surveys = surveysWith("open");
    expect((await post("marked_done")).status).toBe(201);
    expect(h.recorded).toHaveLength(1);
  });

  it("treats marked_done on a finished survey as done, recording nothing", async () => {
    h.surveys = surveysWith("done");
    const res = await post("marked_done");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, already_done: true });
    expect(h.recorded).toHaveLength(0);
  });

  it("still refuses launching a survey that is not open", async () => {
    h.surveys = surveysWith("done");
    expect((await post("launched")).status).toBe(409);
    h.surveys = surveysWith("not_yet");
    expect((await post("marked_done")).status).toBe(409);
    expect(h.recorded).toHaveLength(0);
  });
});
