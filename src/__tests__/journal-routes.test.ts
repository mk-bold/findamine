import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Discovery journal routes: off by default, owner-only, never cached, and a
 * failed or conflicting save is reported as not saved.
 */

type Result = { data: unknown; error: unknown; count?: number | null };
type Call = { table: string; op: string; row?: unknown; filters: [string, string, unknown][] };

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  calls: [] as Call[],
  // Results are taken in order for each table+op.
  queue: {} as Record<string, Result[]>,
  limited: false,
}));

const ENTRY_ID = "11111111-2222-4333-8444-555555555555";
const entry = (over: Record<string, unknown> = {}) => ({
  id: ENTRY_ID, body: "I saw a heron", prompt_key: null, version: 1,
  created_at: "2026-12-08T10:00:00.000Z", updated_at: "2026-12-08T10:00:00.000Z", ...over,
});

function query(table: string) {
  const call: Call = { table, op: "select", filters: [] };
  h.calls.push(call);
  const next = (): Result => h.queue[`${table}.${call.op}`]?.shift() ?? { data: null, error: null };
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.insert = (row: unknown) => { call.op = "insert"; call.row = row; return q; };
  q.update = (row: unknown) => { call.op = "update"; call.row = row; return q; };
  q.delete = () => { call.op = "delete"; return q; };
  for (const m of ["eq", "lt"]) q[m] = (col: string, val: unknown) => { call.filters.push([m, col, val]); return q; };
  for (const m of ["order", "limit"]) q[m] = () => q;
  q.single = async () => next();
  q.maybeSingle = async () => next();
  q.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(next()).then(resolve, reject);
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({ from: (table: string) => query(table) }),
}));
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/origin", () => ({ assertTrustedOrigin: () => {} }));
vi.mock("@/lib/utils/rate-limit", async () => {
  const { ApiError } = await import("@/lib/utils/api-auth");
  return {
    journalLimiter: {
      check: async () => { if (h.limited) throw new ApiError(429, "Too many requests"); },
    },
  };
});
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET as list, POST as create } from "@/app/api/v1/journal/route";
import { PATCH as update, DELETE as remove } from "@/app/api/v1/journal/[entryId]/route";
import { GET as exportNotes } from "@/app/api/v1/journal/export/route";

function req(path: string, method = "GET", body?: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const params = (entryId = ENTRY_ID) => ({ params: Promise.resolve({ entryId }) });
const ownerFilter = (c: Call) => c.filters.some(([m, col, val]) => m === "eq" && col === "user_id" && val === "u1");

beforeEach(() => {
  vi.stubEnv("FINDAMINE_JOURNAL_ENABLED", "1");
  h.user = { id: "u1", role: "teen" };
  h.calls = [];
  h.queue = {};
  h.limited = false;
});
afterEach(() => vi.unstubAllEnvs());

describe("release flag and eligibility", () => {
  it("answers 404 on every route while the flag is off", async () => {
    vi.stubEnv("FINDAMINE_JOURNAL_ENABLED", "");
    const responses = [
      await list(req("/api/v1/journal")),
      await create(req("/api/v1/journal", "POST", { text: "hi" })),
      await update(req(`/api/v1/journal/${ENTRY_ID}`, "PATCH", { text: "hi", version: 1 }), params()),
      await remove(req(`/api/v1/journal/${ENTRY_ID}`, "DELETE"), params()),
      await exportNotes(req("/api/v1/journal/export")),
    ];
    expect(responses.map((r) => r.status)).toEqual([404, 404, 404, 404, 404]);
    expect(h.calls).toHaveLength(0);
  });

  it("requires a sign-in", async () => {
    h.user = null;
    expect((await list(req("/api/v1/journal"))).status).toBe(401);
  });

  it("refuses child accounts and unknown roles without touching the database", async () => {
    for (const role of ["child", "", "superuser"]) {
      h.user = { id: "u1", role };
      expect((await create(req("/api/v1/journal", "POST", { text: "hi" }))).status).toBe(403);
    }
    expect(h.calls).toHaveLength(0);
  });
});

describe("GET /api/v1/journal", () => {
  it("lists only the caller's entries and is never cached", async () => {
    h.queue["journal_entries.select"] = [{ data: [entry()], error: null }];
    const res = await list(req("/api/v1/journal"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect((await res.json()).entries).toHaveLength(1);
    expect(ownerFilter(h.calls[0])).toBe(true);
  });

  it("rejects a malformed page cursor", async () => {
    expect((await list(req("/api/v1/journal?before=yesterday"))).status).toBe(400);
  });

  it("says the journal is not ready when the table is missing", async () => {
    h.queue["journal_entries.select"] = [{ data: null, error: { code: "42P01", message: "relation does not exist" } }];
    const res = await list(req("/api/v1/journal"));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("relation");
  });
});

describe("POST /api/v1/journal", () => {
  it("saves the note for the caller, ignoring nothing the client could use to pick an owner", async () => {
    h.queue["journal_entries.select"] = [{ data: null, error: null, count: 0 }];
    h.queue["journal_entries.insert"] = [{ data: entry({ prompt_key: 1 }), error: null }];
    const res = await create(req("/api/v1/journal", "POST", { text: "I saw a heron", prompt: 1 }));
    expect(res.status).toBe(201);
    const insert = h.calls.find((c) => c.op === "insert")!;
    expect(insert.row).toEqual({ user_id: "u1", body: "I saw a heron", prompt_key: 1 });
  });

  it("rejects a body that names an owner", async () => {
    const res = await create(req("/api/v1/journal", "POST", { text: "hi", user_id: "u2" }));
    expect(res.status).toBe(400);
    expect(h.calls).toHaveLength(0);
  });

  it("stops at the per-person limit", async () => {
    h.queue["journal_entries.select"] = [{ data: null, error: null, count: 500 }];
    expect((await create(req("/api/v1/journal", "POST", { text: "hi" }))).status).toBe(409);
    expect(h.calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("reports a failed insert as a 500 without the database message", async () => {
    h.queue["journal_entries.select"] = [{ data: null, error: null, count: 0 }];
    h.queue["journal_entries.insert"] = [{ data: null, error: { code: "23514", message: "violates check constraint journal_entries_body_length" } }];
    const res = await create(req("/api/v1/journal", "POST", { text: "hi" }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("constraint");
  });

  it("treats an account deleted mid-request as signed out", async () => {
    h.queue["journal_entries.select"] = [{ data: null, error: null, count: 0 }];
    h.queue["journal_entries.insert"] = [{ data: null, error: { code: "P0001", message: "journal owner is not an active account", hint: "journal_owner_inactive" } }];
    expect((await create(req("/api/v1/journal", "POST", { text: "hi" }))).status).toBe(401);
  });

  it("applies the rate limit", async () => {
    h.limited = true;
    expect((await create(req("/api/v1/journal", "POST", { text: "hi" }))).status).toBe(429);
  });
});

describe("PATCH /api/v1/journal/:id", () => {
  it("updates only when id, owner and version all match, and bumps the version", async () => {
    h.queue["journal_entries.update"] = [{ data: entry({ body: "new", version: 2 }), error: null }];
    const res = await update(req(`/api/v1/journal/${ENTRY_ID}`, "PATCH", { text: "new", version: 1 }), params());
    expect(res.status).toBe(200);
    const call = h.calls.find((c) => c.op === "update")!;
    expect(call.row).toEqual({ body: "new", prompt_key: null, version: 2 });
    expect(call.filters).toEqual(expect.arrayContaining([["eq", "id", ENTRY_ID], ["eq", "user_id", "u1"], ["eq", "version", 1]]));
  });

  it("returns 409 with the current note when it changed elsewhere", async () => {
    h.queue["journal_entries.update"] = [{ data: null, error: null }];
    h.queue["journal_entries.select"] = [{ data: entry({ version: 3 }), error: null }];
    const res = await update(req(`/api/v1/journal/${ENTRY_ID}`, "PATCH", { text: "new", version: 1 }), params());
    expect(res.status).toBe(409);
    expect((await res.json()).entry.version).toBe(3);
  });

  it("gives another person's note the same 404 as a missing one", async () => {
    h.queue["journal_entries.update"] = [{ data: null, error: null }];
    h.queue["journal_entries.select"] = [{ data: null, error: null }];
    const res = await update(req(`/api/v1/journal/${ENTRY_ID}`, "PATCH", { text: "new", version: 1 }), params());
    expect(res.status).toBe(404);
    expect(h.calls.every(ownerFilter)).toBe(true);
  });

  it("rejects a malformed id before querying", async () => {
    const res = await update(req("/api/v1/journal/abc", "PATCH", { text: "x", version: 1 }), params("abc"));
    expect(res.status).toBe(404);
    expect(h.calls).toHaveLength(0);
  });
});

describe("DELETE /api/v1/journal/:id", () => {
  it("deletes the caller's note", async () => {
    h.queue["journal_entries.delete"] = [{ data: [{ id: ENTRY_ID }], error: null }];
    const res = await remove(req(`/api/v1/journal/${ENTRY_ID}`, "DELETE"), params());
    expect(res.status).toBe(200);
    expect(ownerFilter(h.calls[0])).toBe(true);
  });

  it("returns 404 when nothing of the caller's matched", async () => {
    h.queue["journal_entries.delete"] = [{ data: [], error: null }];
    expect((await remove(req(`/api/v1/journal/${ENTRY_ID}`, "DELETE"), params())).status).toBe(404);
  });
});

describe("GET /api/v1/journal/export", () => {
  it("downloads the caller's notes as a private JSON file with the question text", async () => {
    h.queue["journal_entries.select"] = [{ data: [entry({ prompt_key: 0 })], error: null }];
    const res = await exportNotes(req("/api/v1/journal/export"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="findamine-journal-/);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const file = await res.json();
    expect(file.notes).toEqual([
      { written: entry().created_at, last_edited: entry().updated_at, question: "What did you notice?", note: "I saw a heron" },
    ]);
    expect(ownerFilter(h.calls[0])).toBe(true);
  });
});
