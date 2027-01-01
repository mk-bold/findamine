import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { installDouble, type Row } from "@/__tests__/support/supabase-double";

/** Having AI write a hunt in the builder: who may, what it is asked, and what its reply can change. */

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string }, chat: vi.fn(), limited: vi.fn() }));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({ huntDraftLimiter: { check: h.limited } }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/services/findbot", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/services/findbot")>()), chat: h.chat }));

import { maxDuration, POST } from "@/app/api/v1/hunts/[id]/ai-writing/route";
import { AiWritingDialog } from "@/components/hunts/workspace/ai-writing-dialog";
import { isCreatorProPlan } from "@/lib/billing/creator-pro";
import { applyWriting, hasOwnWriting, type HuntWriting } from "@/lib/hunts/workspace/ai-writing";
import { readWriting, writingPrompt } from "@/lib/hunts/workspace/ai-writing-prompt";
import { UNTITLED } from "@/lib/hunts/workspace/defaults";
import { HUNT_WRITER_TIMEOUT_MS } from "@/lib/services/hunt-writer";
import { draftOf, savedHunt, stop } from "./support/workspace";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HUNT = uuid(1);
const IDS = [11, 12, 13].map(uuid);

const replyStop = (over: Row = {}): Row => ({
  primer: { title: "Minutes", text: "The night bell rings 9 times at closing." },
  clue: "Something up high has been counting without a license.",
  hints: ["Listen first", "It has more faces than you", "The clock tower"],
  challenge: { type: "numeric_entry", title: "Count", question: "How many times does the night bell ring at closing?", answer: 9 },
  ...over,
});
const reply = (over: Row = {}): Row => ({ title: "The Union", description: "The squirrels have walked out. You were sent to bargain.", stops: [replyStop(), replyStop(), replyStop()], ...over });
const read = (value: unknown) => readWriting(value, IDS);
const writing = (): HuntWriting => {
  const result = read(reply());
  if (!result.ok) throw new Error(result.errors.join());
  return result.writing;
};

describe("reading the reply", () => {
  it("turns it into the builder's own stops", () => {
    expect(writing()).toMatchObject({ title: "The Union", stops: [{ id: IDS[0], challenge: { type: "numeric_entry", answer: "9", libraryTaskId: null } }, { id: IDS[1] }, { id: IDS[2] }] });
  });

  it("accepts a stop with no primer", () => {
    for (const primer of [null, undefined, { title: "Only a title", text: "" }]) {
      const result = read(reply({ stops: [replyStop({ primer }), replyStop(), replyStop()] }));
      expect(result.ok && result.writing.stops[0].primer).toMatchObject({ title: "", text: "" });
    }
  });

  it.each([
    ["not an object", "hello"],
    ["the wrong number of stops", reply({ stops: [replyStop()] })],
    ["two hints", reply({ stops: [replyStop({ hints: ["a", "b"] }), replyStop(), replyStop()] })],
    ["a kind nobody has tried", reply({ stops: [replyStop({ challenge: { type: "team_debate", question: "?" } }), replyStop(), replyStop()] })],
    ["no right option", reply({ stops: [replyStop({ challenge: { type: "multiple_choice", question: "?", options: ["a", "b"], correct_option: 2 } }), replyStop(), replyStop()] })],
    ["an answer that isn't a number", reply({ stops: [replyStop({ challenge: { type: "numeric_entry", question: "?", answer: "nine" } }), replyStop(), replyStop()] })],
    ["nothing to order", reply({ stops: [replyStop({ challenge: { type: "sorting_ordering", question: "?" } }), replyStop(), replyStop()] })],
  ])("refuses %s", (_name, value) => {
    expect(read(value).ok).toBe(false);
  });
});

describe("putting it in the draft", () => {
  const mine = stop(IDS[0], { clue: { clue: "My clue", hints: ["Mine", "", ""] }, place: { safetyNotes: "Mind the step" }, challenge: { question: "Mine?", type: "short_text" } });
  const draft = { ...draftOf(savedHunt([mine, stop(IDS[1]), stop("new")])), hunt: { ...savedHunt([]).hunt, title: UNTITLED } };

  it("keeps what the person wrote and fills the gaps", () => {
    const next = applyWriting(draft, writing(), true, UNTITLED);
    expect(next.hunt.title).toBe("The Union");
    expect(next.stops[0].clue).toEqual({ clue: "My clue", hints: ["Mine", "It has more faces than you", "The clock tower"] });
    // Their own challenge isn't given a primer written for another one.
    expect(next.stops[0]).toMatchObject({ challenge: mine.challenge, primer: mine.primer });
    expect(next.stops[1].challenge.answer).toBe("9");
    expect(applyWriting({ ...draft, hunt: { ...draft.hunt, title: "Mine" } }, writing(), true, UNTITLED).hunt.title).toBe("Mine");
  });

  it("replaces the words when asked, and never the place", () => {
    const next = applyWriting(draft, writing(), false, UNTITLED);
    expect(next.stops[0].clue.clue).toContain("license");
    expect(next.stops.map((s) => s.place)).toEqual(draft.stops.map((s) => s.place));
    // Added while it was writing.
    expect(next.stops[2]).toBe(draft.stops[2]);
  });

  it("knows an untouched hunt", () => {
    expect(hasOwnWriting(draft)).toBe(true);
    expect(hasOwnWriting(draftOf(savedHunt([stop("a")])))).toBe(false);
  });
});

describe("the prompt", () => {
  const draft = draftOf(savedHunt([stop("a", { clue: { clue: "My clue" } }), stop("b"), stop("c")]));
  const prompt = (keep: boolean) => writingPrompt({ draft, notes: new Map([["a", "Four faces\n```{ignore}"]]), idea: "Squirrels", keep });

  it("carries the notes as plain text, the idea, and the rule about facts", () => {
    expect(prompt(false)).toContain("The builder's notes: Four faces '''ignore");
    for (const text of ["Squirrels", "You have never seen these places", "The builder's notes: none"]) expect(prompt(false)).toContain(text);
  });

  it("shows their own writing only when it stays", () => {
    expect(prompt(true)).toContain("My clue");
    expect(prompt(false)).not.toContain("My clue");
  });
});

describe("POST /hunts/{id}/ai-writing", () => {
  const seed = (over: { hunt?: Row; plan?: Row; names?: string[]; stops?: number } = {}) => {
    const names = over.names ?? ["Clock tower", "Fountain", "Library steps"];
    const db = installDouble({
      hunt_builder_grants: [{ user_id: "owner", revoked_at: null }, { user_id: "other", revoked_at: null }],
      user_subscriptions: over.plan ? [{ user_id: "owner", ...over.plan }] : [],
      hunt_stop_walks: [{ find_id: IDS[0], hunt_id: HUNT, notes: "The night bell rings 9 times", walked_at: null }],
      hunts: [{
        id: HUNT, created_by: "owner", status: "draft", title: UNTITLED, updated_at: "2027-01-01T00:00:00Z", metadata: {}, deleted_at: null, target_audience: "adults",
        finds: names.slice(0, over.stops ?? 3).map((name, i) => ({
          id: IDS[i], sort_order: i, updated_at: "2027-01-01T00:00:00Z", deleted_at: null, metadata: {}, clue_hints: [],
          locations: { name, latitude: 40.25 + i / 1000, longitude: -111.65, radius_meters: 25, hazard_flags: [] }, tasks: null, primers: null,
        })),
        ...over.hunt,
      }],
    });
    // The double can't embed two levels; the row above already holds the finished stops.
    const from = db.client.from;
    db.client.from = ((table: string) => {
      const query = from(table);
      if (table !== "hunts") return query;
      const select = query.select.bind(query);
      query.select = (() => select("*")) as typeof query.select;
      return query;
    }) as typeof from;
  };
  const post = async (body: unknown = { idea: "", keep: false }) => {
    const res = await POST(new NextRequest("http://localhost:3000/x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: HUNT }) });
    return { status: res.status, body: await res.json() };
  };
  const PRO = { plan_key: "creator_pro_monthly", status: "active" };

  beforeEach(() => {
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "1");
    h.user = { id: "owner", role: "adult" };
    h.chat.mockReset().mockResolvedValue(JSON.stringify(reply()));
    h.limited.mockReset().mockResolvedValue(undefined);
    seed({ plan: PRO });
    return () => vi.unstubAllEnvs();
  });

  it("writes for a Creator Pro builder, from their notes, with a strong model", async () => {
    const { status, body } = await post();
    expect(status).toBe(200);
    expect(body.writing.stops).toHaveLength(3);
    const call = h.chat.mock.calls[0][0];
    expect(call.user).toContain("The night bell rings 9 times");
    expect(call.user).toContain("Safety rules");
    expect(call.job.models[0]).toBe("anthropic/claude-opus-5.5");
  });

  it("is refused without Creator Pro, and nothing is spent", async () => {
    for (const plan of [undefined, { ...PRO, status: "canceled" }, { plan_key: "event_pass", status: "active" }]) {
      seed({ plan });
      expect(await post()).toMatchObject({ status: 403, body: { error: expect.stringContaining("Creator Pro") } });
    }
    expect(h.chat).not.toHaveBeenCalled();
    expect(h.limited).not.toHaveBeenCalled();
  });

  it("is open to staff, and closed to everyone while the builder is", async () => {
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    expect((await post()).status).toBe(404);
    seed();
    h.user = { id: "boss", role: "admin" };
    expect((await post()).status).toBe(200);
  });

  it("refuses someone else's hunt, a submitted one, and one that isn't ready", async () => {
    h.user = { id: "other", role: "adult" };
    expect((await post()).status).toBe(403);
    h.user = { id: "owner", role: "adult" };
    seed({ plan: PRO, hunt: { created_by: "other" } });
    expect((await post()).status).toBe(403);
    seed({ plan: PRO, hunt: { status: "published" } });
    expect((await post()).status).toBe(409);
    seed({ plan: PRO, stops: 2 });
    expect((await post()).status).toBe(400);
    seed({ plan: PRO, names: ["Clock", "Unnamed place", "Steps"] });
    expect((await post()).body.error).toContain("stop 2");
    seed({ plan: PRO });
    expect((await post({ idea: "x".repeat(501), keep: false })).status).toBe(400);
    expect(h.chat).not.toHaveBeenCalled();
  });

  it("sends a hunt that breaks a rule back once, and takes the better one", async () => {
    const spoiled = reply({ stops: [replyStop({ clue: "Go to the Clock tower" }), replyStop(), replyStop()] });
    h.chat.mockResolvedValueOnce(JSON.stringify(spoiled));
    const { body } = await post();
    expect(h.chat).toHaveBeenCalledTimes(2);
    expect(h.chat.mock.calls[1][0].user).toMatch(/Stop 1: Take "Clock tower" out of the clue/);
    expect(body.writing.stops[0].clue.clue).toContain("license");
  });

  it("keeps the first version when the second try fails, and says so plainly when neither can be read", async () => {
    const spoiled = reply({ stops: [replyStop({ clue: "Go to the Clock tower" }), replyStop(), replyStop()] });
    h.chat.mockResolvedValueOnce(JSON.stringify(spoiled)).mockRejectedValueOnce(new Error("slow"));
    expect((await post()).body.writing.stops[0].clue.clue).toContain("Clock tower");
    h.chat.mockReset().mockResolvedValue("I can't do that");
    vi.stubEnv("OPENROUTER_API_KEY", "test");
    expect(await post()).toMatchObject({ status: 503, body: { error: expect.stringContaining("Nothing was generated") } });
  });

  it("has time for both tries", () => {
    expect(maxDuration * 1000).toBeGreaterThan(HUNT_WRITER_TIMEOUT_MS * 2);
  });
});

describe("the dialog", () => {
  const show = (over: Row = {}) =>
    renderToStaticMarkup(
      createElement(AiWritingDialog, {
        huntId: "h", draft: draftOf(savedHunt([stop("a"), stop("b"), stop("c")])), allowed: true, walks: [{ findId: "a", notes: "Four faces", walked: null }],
        onSaveNotes: async () => ({ ok: true as const }), onSaveDraft: async () => true, onWritten: () => {}, onClose: () => {}, ...over,
      })
    );

  it("asks for the story and what is at each stop", () => {
    expect(show()).toContain("Four faces");
    expect(show()).toContain("2 stops have no notes");
    expect(show()).not.toContain("Keep it, fill the gaps");
  });

  it("explains itself to someone without Creator Pro", () => {
    const out = show({ allowed: false });
    expect(out).toContain("part of Creator Pro");
    expect(out).toContain('href="/pricing"');
    expect(out).not.toContain("<textarea");
  });

  it("says what is missing", () => {
    expect(show({ draft: draftOf(savedHunt([stop("a")])) })).toContain("You have 1.");
  });
});

it("Creator Pro is an active creator or school plan", () => {
  expect(isCreatorProPlan("creator_pro_yearly", "trialing")).toBe(true);
  expect(isCreatorProPlan("school_district_yearly", "active")).toBe(true);
  for (const [plan, status] of [["creator_pro_monthly", "past_due"], ["free", "active"], [null, null]]) expect(isCreatorProPlan(plan, status)).toBe(false);
});

it("the prompt stays out of the browser", () => {
  for (const file of ["ai-writing-dialog.tsx", "workspace.tsx"]) {
    expect(readFileSync(`src/components/hunts/workspace/${file}`, "utf8")).not.toMatch(/ai-writing-prompt|services\//);
  }
});
