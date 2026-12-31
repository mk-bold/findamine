import { describe, expect, it, vi } from "vitest";
import { parseImportArgs, type ImportOptions } from "@/lib/hunts/file/options";
import { importHunt, type ImportDeps } from "@/lib/hunts/file/import";
import { huntIdFor, planHunt } from "@/lib/hunts/file/plan";
import { REFUSED, buildImportSql } from "@/lib/hunts/file/sql";
import type { OsmCheckResult } from "@/lib/safety/osm-stop-check";
import { exampleJson, exampleWith, parsed } from "./support/hunt-file";

type Json = Record<string, unknown>;

const OWNER = "11111111-1111-4111-8111-111111111111";
const REF = "abcdefghijklmnopqrst";
const RUN = "run-1";
const WRITE: ImportOptions = { mode: "write", file: "x.json", ownerId: OWNER, target: { kind: "project", ref: REF, host: `db.${REF}.supabase.co` } };
const DRY: ImportOptions = { mode: "dry-run", file: "x.json" };

const pin = (change: Partial<OsmCheckResult> = {}): OsmCheckResult => ({ status: "ok", blocked: false, blocks: [], warnings: [], ...change });

function setup(change: Partial<ImportDeps> = {}) {
  const lines: string[] = [];
  const draft = { status: "draft", is_public: false, review_status: "not_submitted", run_id: RUN, revision: 1, stops: 4 };
  const execute = vi.fn(async (sql: string): Promise<Json[]> => (sql.startsWith("SELECT") ? [draft] : []));
  const checkPin = vi.fn(async () => pin());
  const deps: ImportDeps = { execute, checkPin, print: (line) => lines.push(line), showReport: vi.fn(), runId: RUN, ...change };
  return { deps, execute, checkPin, draft, output: () => lines.join("\n") };
}

describe("parseImportArgs", () => {
  const ok = (...argv: string[]) => {
    const result = parseImportArgs(argv);
    if (!result.ok) throw new Error(result.error);
    return result.options;
  };
  const refused = (...argv: string[]) => {
    const result = parseImportArgs(argv);
    return result.ok ? "" : result.error;
  };

  it("is a dry run unless --write is given", () => {
    expect(ok("hunt.json")).toEqual({ mode: "dry-run", file: "hunt.json" });
  });

  it("writes only with an owner id and a typed project ref", () => {
    expect(ok("hunt.json", "--write", "--owner", OWNER, "--project-ref", REF)).toEqual({ ...WRITE, file: "hunt.json" });
    expect(refused("hunt.json", "--write", "--project-ref", REF)).toContain("--owner");
    expect(refused("hunt.json", "--write", "--owner", "me", "--project-ref", REF)).toContain("--owner");
    expect(refused("hunt.json", "--write", "--owner", OWNER)).toContain("--project-ref");
    expect(refused("hunt.json", "--write", "--owner", OWNER, "--project-ref", "prod; x")).toContain("--project-ref");
  });

  it("refuses write flags without --write, unknown flags, and more or less than one file", () => {
    expect(refused("hunt.json", "--project-ref", REF)).toContain("--write");
    expect(refused("hunt.json", "--force")).toContain("--force");
    expect(refused("a.json", "b.json")).toContain("one hunt file");
    expect(refused()).toContain("one hunt file");
  });

  it("takes a scratch database only on this computer", () => {
    const local = (url: string) => ["hunt.json", "--write", "--owner", OWNER, "--local-db", url];
    expect(ok(...local("postgresql://postgres@127.0.0.1:5433/scratch"))).toMatchObject({ target: { kind: "local", host: "127.0.0.1:5433" } });
    for (const url of [`postgresql://postgres@db.${REF}.supabase.co/postgres`, "postgresql://localhost/x?host=db.example.com", "nonsense"]) {
      expect(refused(...local(url)), url).toContain("--local-db");
    }
    expect(refused(...local("postgresql://localhost/x"), "--project-ref", REF)).toContain("--project-ref");
  });
});

describe("a dry run", () => {
  it("shows the plan and touches neither the database nor the network", async () => {
    const { deps, execute, checkPin, output } = setup();
    expect(await importHunt(exampleJson(), DRY, deps)).toEqual({ outcome: "dry-run" });
    expect(execute).not.toHaveBeenCalled();
    expect(checkPin).not.toHaveBeenCalled();
    for (const part of [huntIdFor("example-lantern-row"), "Marrowby Pump", "draft", "Nothing was written"]) expect(output()).toContain(part);
  });

  it("reports a broken file and a failed gate", async () => {
    const broken = setup();
    expect(await importHunt({ title: "x" }, DRY, broken.deps)).toEqual({ outcome: "invalid" });
    expect(broken.output()).toContain("stops");

    const gate = setup();
    expect(await importHunt(exampleWith({}, { index: 0, change: { hints: ["One."] } }), DRY, gate.deps)).toEqual({ outcome: "refused" });
  });
});

describe("a write", () => {
  it("names the target before it sends anything, then confirms the draft", async () => {
    const { deps, execute, checkPin, output } = setup();
    execute.mockImplementationOnce(async () => {
      expect(output()).toContain(`db.${REF}.supabase.co`);
      return [];
    });
    expect(await importHunt(exampleJson(), WRITE, deps)).toEqual({ outcome: "created", huntId: huntIdFor("example-lantern-row") });
    expect(checkPin).toHaveBeenCalledTimes(4);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("tells an update and an unchanged hunt apart", async () => {
    const run = async (row: Json) => {
      const { deps, draft } = setup();
      const execute = async (sql: string) => (sql.startsWith("SELECT") ? [{ ...draft, ...row }] : []);
      return (await importHunt(exampleJson(), WRITE, { ...deps, execute })).outcome;
    };
    expect(await run({ revision: 2 })).toBe("updated");
    expect(await run({ run_id: "an earlier run" })).toBe("unchanged");
  });

  it("sends nothing when a gate fails", async () => {
    const { deps, execute, checkPin } = setup();
    const untried = exampleWith({}, { index: 3, change: { type: "team_debate", content: { question: "Argue it out.", hints: ["a", "b", "c"] } } });
    expect(await importHunt(untried, WRITE, deps)).toEqual({ outcome: "refused" });
    expect(execute).not.toHaveBeenCalled();
    expect(checkPin).not.toHaveBeenCalled();
  });

  it("sends nothing when the map check blocks a pin, wants a note, or can't be reached", async () => {
    const message = "OpenStreetMap says no.";
    const results: OsmCheckResult[] = [
      pin({ blocked: true, blocks: [{ kind: "rail_line", distanceM: 2, message }] }),
      pin({ warnings: [{ kind: "near_homes", distanceM: 10, message }] }),
      pin({ status: "unavailable" }),
    ];
    for (const result of results) {
      const { deps, execute } = setup({ checkPin: async () => result });
      expect(await importHunt(exampleJson(), WRITE, deps)).toEqual({ outcome: "refused" });
      expect(execute).not.toHaveBeenCalled();
    }
  });

  it("accepts a map warning at a stop that has a safety note", async () => {
    const warning = pin({ warnings: [{ kind: "near_homes", distanceM: 10, message: "Homes nearby." }] });
    const noted = parsed(exampleJson()).stops.find((s) => s.safety);
    const { deps } = setup({ checkPin: async (lat, lng) => (lat === noted?.lat && lng === noted.lng ? warning : pin()) });
    expect((await importHunt(exampleJson(), WRITE, deps)).outcome).toBe("created");
  });

  it("passes on a refusal from the database, and does not claim success after any other error", async () => {
    for (const [message, outcome] of [[`${REFUSED} this hunt has been played.`, "refused"], ["connection reset", "failed"]]) {
      const { deps, output } = setup({ execute: async () => Promise.reject(new Error(message)) });
      expect(await importHunt(exampleJson(), WRITE, deps)).toEqual({ outcome });
      expect(output()).toContain(message);
    }
  });

  it("fails when the read-back is missing, public, or short of stops", async () => {
    for (const rows of [[], [{ status: "published" }], [{ is_public: true }], [{ stops: 3 }]] as Json[][]) {
      const { deps, draft } = setup();
      const execute = async (sql: string) => (sql.startsWith("SELECT") ? rows.map((row) => ({ ...draft, ...row })) : []);
      expect((await importHunt(exampleJson(), WRITE, { ...deps, execute })).outcome).toBe("failed");
    }
  });
});

describe("buildImportSql", () => {
  it("is one statement whatever the hunt text says", () => {
    const nasty = "It's $$ over'; DROP TABLE hunts; -- \\ $& $1";
    const sql = buildImportSql({ plan: planHunt(parsed(exampleWith({ title: nasty }))), ownerId: OWNER, runId: RUN });
    const tag = /^DO (\$import_[0-9a-f]{64}\$)/.exec(sql)?.[1] ?? "none";
    expect(sql.split(tag)).toHaveLength(3);
    expect(sql).toContain(JSON.stringify(nasty).slice(1, -1).replaceAll("'", "''"));
  });

  it("never sets a hunt to anything but a private draft", () => {
    const sql = buildImportSql({ plan: planHunt(parsed(exampleJson())), ownerId: OWNER, runId: RUN });
    expect(sql).not.toMatch(/'published'|'approved'|is_public\s*=\s*true/i);
  });
});
