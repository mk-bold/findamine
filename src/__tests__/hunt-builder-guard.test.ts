import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { NextRequest } from "next/server";
import { installDouble, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Every hunt-building route goes through requireHuntBuilder. The first half
 * reads the source, so a new route that skips it fails here. The second half
 * calls the routes.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  grantsDown: false,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: () => {},
}));
vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => {
      const { client } = m.current();
      if (!h.grantsDown) return client;
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: { message: "down" } }) };
      return { ...client, from: (table: string) => (table === "hunt_builder_grants" ? q : client.from(table)) };
    },
  };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => {
  const limiter = { check: async () => {}, checkKey: async () => {} };
  return { generalLimiter: limiter, publishLimiter: limiter, uploadLimiter: limiter, aiLimiter: limiter };
});
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const API_ROOT = join(process.cwd(), "src/app/api/v1");
const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

/** Writers that are not hunt building, or are limited to staff another way. Each needs a reason. */
const EXEMPT: Record<string, string> = {
  "hunts/[id] DELETE": "the owner may delete their hunt after access is revoked",
  "hunts/[id]/unpublish POST": "the owner may take their hunt down after access is revoked",
  "hunts/[id]/review POST": "reviewers only (admin, researcher)",
  "hunts/[id]/rate POST": "players rate hunts they played",
  "hunts/[id]/wrapup PATCH": "players' own end-of-hunt choices",
  "ai/generate-module POST": "admins and researchers only (canUseAiHuntBuilder)",
};

/** API files that may still name the hunt_creator role, and why. */
const ROLE_LIST_ALLOWED: Record<string, string> = {
  "admin/users/[id]": "the list of valid roles",
  "ai/content": "followed by canUseAiHuntBuilder (staff only)",
  "ai/generate-clue": "followed by canUseAiHuntBuilder (staff only)",
  "ai/generate-module": "followed by canUseAiHuntBuilder (staff only)",
  "ai/recommend-hunt": "followed by canUseAiHuntBuilder (staff only)",
  "ai/suggest-pairings": "followed by canUseAiHuntBuilder (staff only)",
  "analytics/insights": "anonymous play statistics, not building",
  onboarding: "wording of the next step",
  "teams/form": "class teams, not building",
};

interface RouteFile {
  name: string;
  source: string;
}

const files: RouteFile[] = (readdirSync(API_ROOT, { recursive: true }) as string[])
  .filter((f) => f.endsWith(`${sep}route.ts`))
  .map((f) => ({
    name: relative(API_ROOT, join(API_ROOT, f)).split(sep).slice(0, -1).join("/"),
    source: readFileSync(join(API_ROOT, f), "utf8").replace(/\r\n/g, "\n"),
  }));

/** Top-level functions of a file, by name. A function ends where the next top-level statement starts. */
function functionsOf(source: string): Map<string, string> {
  const found = new Map<string, string>();
  const start = /^(?:export )?(?:async )?function (\w+)/gm;
  for (let m = start.exec(source); m; m = start.exec(source)) {
    const end = source.indexOf("\n}\n", m.index);
    found.set(m[1], source.slice(m.index, end === -1 ? undefined : end));
  }
  return found;
}

/** Whether a handler calls the check, itself or through a function in the same file. */
function isGuarded(handler: string, functions: Map<string, string>): boolean {
  if (/await requireHuntBuilder\(/.test(handler)) return true;
  return [...functions].some(
    ([name, body]) => new RegExp(`await ${name}\\(`).test(handler) && /await requireHuntBuilder\(/.test(body)
  );
}

const CONTENT_WRITE =
  /\.from\(\s*"(?:hunts|finds|locations|tasks|primers)"\s*\)\s*(?:\/\/[^\n]*\s*)*\.(?:insert|update|upsert|delete)\(|rpc\(\s*"insert_location"/;
const BUILDER_PATH = /^(?:hunts|locations|tasks|primers)(?:\/|$)/;

function unguardedWriters(routes: RouteFile[]): string[] {
  return routes.flatMap(({ name, source }) => {
    if (/create(?:Crud|Item)Handlers\(/.test(source)) return []; // guarded in crud-helpers, below
    const functions = functionsOf(source);
    return WRITE_METHODS.flatMap((method) => {
      const handler = functions.get(method);
      const exported = handler ?? (new RegExp(`export const (?:\\{[^}]*\\b)?${method}\\b`).test(source) ? "" : undefined);
      if (exported === undefined) return [];
      const builds = BUILDER_PATH.test(name) || CONTENT_WRITE.test(source);
      return builds && !isGuarded(exported, functions) ? [`${name} ${method}`] : [];
    });
  });
}

describe("source: no hunt-building route skips the shared check", () => {
  it("finds the API routes", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it("every route that writes hunts, stops, places, challenges or primers calls requireHuntBuilder", () => {
    expect(unguardedWriters(files).filter((r) => !(r in EXEMPT))).toEqual([]);
  });

  it("the exceptions are all still real", () => {
    expect(Object.keys(EXEMPT).filter((r) => !unguardedWriters(files).includes(r))).toEqual([]);
  });

  it("would catch a new route that forgets", () => {
    const body = (table: string) => `export async function POST() {\n  await db.from("${table}").insert({});\n}\n`;
    expect(unguardedWriters([{ name: "imports", source: body("finds") }])).toEqual(["imports POST"]);
    expect(unguardedWriters([{ name: "imports", source: body("kudos") }])).toEqual([]);
    expect(unguardedWriters([{ name: "hunts/[id]/copy-stops", source: "export async function PATCH() {\n  await helper();\n}\n" }])).toEqual([
      "hunts/[id]/copy-stops PATCH",
    ]);
    // Importing the check is not enough: the handler has to call it.
    const imported = `import { requireHuntBuilder } from "x";\n${body("hunts")}`;
    expect(unguardedWriters([{ name: "imports", source: imported }])).toEqual(["imports POST"]);
  });

  it("the shared task and primer handlers all call it", () => {
    const source = readFileSync(join(process.cwd(), "src/lib/utils/crud-helpers.ts"), "utf8");
    const handlers = source.match(/async function (?:GET|POST|PUT|DELETE)\(/g) ?? [];
    expect(handlers).toHaveLength(5);
    expect(source.match(/await requireHuntBuilder\(await getAuthUser\(request\)\)/g)).toHaveLength(5);
  });

  it("no other route decides by a role list that includes hunt creators", () => {
    const named = files.filter((f) => /"hunt_creator"/.test(f.source)).map((f) => f.name).sort();
    expect(named).toEqual(Object.keys(ROLE_LIST_ALLOWED).sort());
    for (const name of named.filter((n) => n.startsWith("ai/"))) {
      expect(files.find((f) => f.name === name)!.source).toMatch(/if \(!canUseAiHuntBuilder\(user\)\)/);
    }
  });
});

const HUNT = "11111111-1111-4111-8111-111111111111";
const STOP = "22222222-2222-4222-8222-222222222222";
const PLACE = "33333333-3333-4333-8333-333333333333";
type Handler = (request: NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

const PARAMS = { id: HUNT, findId: STOP };
/** [module path, method] of every route that must refuse people without access. */
const GUARDED: [string, string][] = [
  ["hunts", "POST"],
  ["hunts/[id]", "PUT"],
  ["hunts/[id]/clone", "POST"],
  ["hunts/[id]/publish", "POST"],
  ["hunts/[id]/schedule", "PUT"],
  ["hunts/[id]/cover", "POST"],
  ["hunts/[id]/cover", "DELETE"],
  ["hunts/[id]/learning-rules", "PUT"],
  ["hunts/[id]/appeal", "POST"],
  ["hunts/[id]/finds", "POST"],
  ["hunts/[id]/finds/order", "PUT"],
  ["hunts/[id]/finds/[findId]", "PUT"],
  ["hunts/[id]/finds/[findId]", "DELETE"],
  ["locations", "GET"],
  ["locations", "POST"],
  ["locations/[id]", "GET"],
  ["locations/[id]", "PUT"],
  ["locations/[id]", "DELETE"],
  ["locations/safety-check", "POST"],
  ["tasks", "GET"],
  ["tasks", "POST"],
  ["tasks/[id]", "GET"],
  ["tasks/[id]", "PUT"],
  ["tasks/[id]", "DELETE"],
  ["primers", "GET"],
  ["primers", "POST"],
  ["primers/[id]", "GET"],
  ["primers/[id]", "PUT"],
  ["primers/[id]", "DELETE"],
  ["media/upload", "POST"],
];

const modules = (import.meta as unknown as {
  glob: (pattern: string) => Record<string, () => Promise<unknown>>;
}).glob("../app/api/v1/**/route.ts");

async function call(path: string, method: string): Promise<Response> {
  const mod = (await modules[`../app/api/v1/${path}/route.ts`]()) as Record<string, Handler>;
  const init: { method: string; body?: BodyInit; headers?: Record<string, string> } = { method };
  if (path === "media/upload" || path.endsWith("/cover")) {
    if (method === "POST") {
      const form = new FormData();
      form.append("file", new File(["x"], "a.jpg", { type: "image/jpeg" }));
      form.append("purpose", "hunt_media");
      init.body = form;
    }
  } else if (method !== "GET") {
    init.body = JSON.stringify({ title: "New", document: "creator_agreement", accepted: true });
    init.headers = { "Content-Type": "application/json" };
  }
  return mod[method](new NextRequest(`http://localhost:3000/api/v1/${path}`, init), { params: Promise.resolve(PARAMS) });
}

function seed(grant: { revoked_at: string | null } | null): SupabaseDouble {
  return installDouble({
    hunt_builder_grants: grant ? [{ user_id: "owner", ...grant }] : [],
    hunts: [{ id: HUNT, title: "Mine", created_by: "owner", status: "published", review_status: "approved", is_public: true, is_template: true, metadata: {}, deleted_at: null }],
    finds: [{ id: STOP, hunt_id: HUNT, location_id: PLACE, sort_order: 0, deleted_at: null }],
    locations: [{ id: HUNT, name: "Place", created_by: "owner", is_library: true, deleted_at: null }],
    tasks: [{ id: HUNT, title: "Task", content: { correct_answer: "key" }, created_by: "owner", is_library: true, deleted_at: null }],
    primers: [{ id: HUNT, title: "Primer", created_by: "owner", is_library: true, deleted_at: null }],
  }, { embeds: { hunts: { finds: { table: "finds", localKey: "id", foreignKey: "hunt_id", many: true } } } });
}

const ACTIVE = { revoked_at: null };
const REVOKED = { revoked_at: "2026-12-30T00:00:00Z" };
const writesIn = (db: SupabaseDouble) => db.log.filter((entry) => entry.op !== "select");

// Loaded up front: the image library alone can take longer than one test is given.
beforeAll(async () => {
  await Promise.all(GUARDED.map(([path]) => modules[`../app/api/v1/${path}/route.ts`]()));
}, 60_000);

beforeEach(() => {
  vi.stubEnv("FINDAMINE_LEARNING_RULES_ENABLED", "1");
  h.grantsDown = false;
  h.user = { id: "owner", role: "teacher" };
});

describe.each(GUARDED)("%s %s", (path, method) => {
  it("refuses everyone without access, and writes nothing", async () => {
    for (const [role, grant] of [
      ["adult", null], ["parent", null], ["teacher", null], ["hunt_creator", null],
      ["teacher", REVOKED], ["adult", REVOKED],
      ["teen", ACTIVE], ["child", ACTIVE],
    ] as const) {
      h.user = { id: "owner", role };
      const db = seed(grant);
      expect((await call(path, method)).status, `${role} ${JSON.stringify(grant)}`).toBe(403);
      expect(writesIn(db)).toEqual([]);
    }
  });

  it("refuses signed-out callers, and denies when access can't be checked", async () => {
    const db = seed(ACTIVE);
    h.user = null;
    expect((await call(path, method)).status).toBe(401);
    h.user = { id: "owner", role: "teacher" };
    h.grantsDown = true;
    expect((await call(path, method)).status).toBe(503);
    expect(writesIn(db)).toEqual([]);
  });
});

describe("with access", () => {
  it("lets every grantable role, and staff without a grant, past the check", async () => {
    for (const [role, grant] of [
      ["adult", ACTIVE], ["parent", ACTIVE], ["teacher", ACTIVE], ["hunt_creator", ACTIVE],
      ["admin", null], ["researcher", null],
    ] as const) {
      h.user = { id: "owner", role };
      seed(grant);
      for (const path of ["locations", "tasks", "primers"]) {
        expect((await call(path, "GET")).status, `${role} ${path}`).toBe(200);
      }
      // Past the check: refused for the empty checklist, not for access.
      const db = seed(grant);
      db.table("hunts")[0].status = "draft";
      expect((await call("hunts/[id]/publish", "POST")).status, role).toBe(400);
    }
  });

  it("still asks everyone but staff for the creator agreement, adults and parents included", async () => {
    for (const role of ["adult", "parent", "teacher", "hunt_creator"]) {
      h.user = { id: "owner", role };
      const db = seed(ACTIVE);
      for (const path of ["hunts", "hunts/[id]/clone"]) {
        const res = await call(path, "POST");
        expect(res.status, `${role} ${path}`).toBe(409);
        expect((await res.json()).code).toBe("needs_creator_agreement");
      }
      expect(writesIn(db)).toEqual([]);
    }
    h.user = { id: "owner", role: "admin" };
    seed(null);
    expect((await call("hunts", "POST")).status).toBe(201);
  });

  it("records the creator agreement only from people who can build", async () => {
    h.user = { id: "owner", role: "adult" };
    seed(null);
    expect((await call("legal/accept", "POST")).status).toBe(403);
    const db = seed(ACTIVE);
    expect((await call("legal/accept", "POST")).status).toBe(201);
    expect(db.table("legal_acceptances")).toHaveLength(1);
  });
});

describe("after access is revoked", () => {
  it("the owner can still view, unpublish and delete their hunt, whatever their role", async () => {
    for (const role of ["teacher", "hunt_creator", "adult", "parent"]) {
      h.user = { id: "owner", role };
      const db = seed(REVOKED);
      const view = await call("hunts/[id]", "GET");
      expect(view.status).toBe(200);
      expect((await view.json()).hunt).toMatchObject({ title: "Mine", viewer_can_build: false });

      expect((await call("hunts/[id]/unpublish", "POST")).status).toBe(200);
      expect(db.table("hunts")[0]).toMatchObject({ status: "draft", is_public: false });

      expect((await call("hunts/[id]", "DELETE")).status).toBe(200);
      expect(db.table("hunts")[0].deleted_at).toBeTruthy();
    }
  });

  it("nobody else can unpublish or delete it", async () => {
    const db = seed(ACTIVE);
    for (const role of ["teacher", "adult", "teen", "child"]) {
      h.user = { id: "stranger", role };
      expect((await call("hunts/[id]/unpublish", "POST")).status).toBe(403);
      expect((await call("hunts/[id]", "DELETE")).status).toBe(403);
    }
    h.user = null;
    expect((await call("hunts/[id]/unpublish", "POST")).status).toBe(401);
    expect((await call("hunts/[id]", "DELETE")).status).toBe(401);
    expect(writesIn(db)).toEqual([]);
  });

  it("hunt search and the curriculum treat them as a player: no places, no answer keys", async () => {
    const { GET: curriculum } = await import("@/app/api/v1/curriculum/route");
    const read = async () => (await curriculum(new NextRequest("http://localhost:3000/api/v1/curriculum"))).text();
    seed(ACTIVE);
    expect(await read()).toContain("correct_answer");
    for (const grant of [REVOKED, null]) {
      seed(grant);
      expect(await read()).not.toContain("correct_answer");
    }
    seed(ACTIVE);
    h.grantsDown = true;
    expect(await read()).not.toContain("correct_answer");
  });
});
