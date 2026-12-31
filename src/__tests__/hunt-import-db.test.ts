import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { importHunt, type ImportResult } from "@/lib/hunts/file/import";
import { parseImportArgs } from "@/lib/hunts/file/options";
import { planHunt, type HuntPlan } from "@/lib/hunts/file/plan";
import { buildImportSql } from "@/lib/hunts/file/sql";
import { supabaseQuery } from "../../scripts/lib/supabase-query.mjs";
import { exampleJson, exampleWith, parsed } from "./support/hunt-file";

/**
 * The importer against a real Postgres. Skipped unless HUNT_IMPORT_TEST_DB is
 * the address of a scratch database on this computer that has the migrations
 * applied, for example postgresql://postgres@127.0.0.1:54329/scratch
 */

type Json = Record<string, unknown>;

const URL_VAR = process.env.HUNT_IMPORT_TEST_DB;
const ADMIN = randomUUID();
const TEACHER = randomUUID();
const TEEN = randomUUID();

/** The command's own rule keeps this off any database that isn't local. */
function localTarget(url: string) {
  const args = parseImportArgs(["x.json", "--write", "--owner", ADMIN, "--local-db", url]);
  if (!args.ok || args.options.mode !== "write") throw new Error(args.ok ? "not a write" : args.error);
  return args.options.target;
}

describe.skipIf(!URL_VAR)("importing into Postgres", { timeout: 120_000 }, () => {
  const target = localTarget(URL_VAR ?? "postgresql://localhost/unused");
  const query = supabaseQuery(target);
  beforeAll(async () => {
    await query(`INSERT INTO public.users (id, email, role) VALUES ('${ADMIN}', '${ADMIN}@example.com', 'admin'),
      ('${TEACHER}', '${TEACHER}@example.com', 'teacher'), ('${TEEN}', '${TEEN}@example.com', 'teen')`);
  });

  const newKey = () => `test-${randomUUID()}`;
  const idOf = (key: string) => planHunt(parsed(exampleWith({ key }))).huntId;

  async function run(input: unknown, ownerId = ADMIN): Promise<ImportResult & { output: string }> {
    const lines: string[] = [];
    const result = await importHunt(input, { mode: "write", file: "x.json", ownerId, target }, {
      execute: query,
      checkPin: async () => ({ status: "ok", blocked: false, blocks: [], warnings: [] }),
      print: (line) => lines.push(line),
      showReport: () => {},
      runId: randomUUID(),
    });
    return { ...result, output: lines.join("\n") };
  }

  const one = async (sql: string): Promise<Json> => (await query(sql))[0];
  /** Everything stored for a hunt, to show that a refused run changed nothing. */
  const snapshot = (id: string) =>
    one(`SELECT to_jsonb(h) AS hunt, (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) FROM public.finds f WHERE f.hunt_id = h.id) AS finds
         FROM public.hunts h WHERE id = '${id}'`);
  const totals = () =>
    one(`SELECT (SELECT count(*) FROM public.hunts) AS hunts, (SELECT count(*) FROM public.finds) AS finds, (SELECT count(*) FROM public.locations) AS locations,
         (SELECT count(*) FROM public.tasks) AS tasks, (SELECT count(*) FROM public.primers) AS primers`);

  /** Rebuilds the planned rows from what the database holds. */
  async function storedStops(id: string): Promise<Json[]> {
    const rows = await query(`
      SELECT jsonb_build_object(
        'location', (SELECT jsonb_object_agg(k, v) FROM jsonb_each(to_jsonb(l)) AS e(k, v)
          WHERE k IN ('name','latitude','longitude','radius_meters','location_type','safety_notes','hazard_flags')),
        'primer', CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object('title', p.title, 'content', p.content,
          'subject_domain', p.subject_domain, 'estimated_minutes', p.estimated_minutes) END,
        'task', jsonb_build_object('title', t.title, 'subject_domain', t.subject_domain, 'challenge_type', t.challenge_type,
          'content', t.content, 'difficulty_level', t.difficulty_level, 'estimated_minutes', t.estimated_minutes),
        'find', jsonb_build_object('sort_order', f.sort_order, 'clue_text', f.clue_text, 'clue_hints', f.clue_hints,
          'hot_cold_enabled', f.hot_cold_enabled, 'scaffolding_level', f.scaffolding_level, 'reading_check', f.reading_check,
          'metadata', f.metadata #- '{hunt_file,fingerprint}')) AS stop,
        extensions.st_y(l.coordinates::extensions.geometry) = l.latitude AND extensions.st_x(l.coordinates::extensions.geometry) = l.longitude AS pin_matches
      FROM public.finds f JOIN public.locations l ON l.id = f.location_id JOIN public.tasks t ON t.id = f.task_id
        LEFT JOIN public.primers p ON p.id = f.primer_id
      WHERE f.hunt_id = '${id}' AND f.deleted_at IS NULL ORDER BY f.sort_order`);
    expect(rows.every((r) => r.pin_matches)).toBe(true);
    return rows.map((r) => r.stop as Json);
  }

  async function expectStored(plan: HuntPlan): Promise<void> {
    expect(await storedStops(plan.huntId)).toEqual(JSON.parse(JSON.stringify(plan.stops)));
    const { hunt } = (await snapshot(plan.huntId)) as { hunt: Json };
    const { hunt_file, ...metadata } = hunt.metadata as Json;
    expect(hunt_file).toMatchObject({ key: plan.key });
    expect({ ...hunt, metadata }).toMatchObject(JSON.parse(JSON.stringify(plan.hunt)));
    expect(hunt).toMatchObject({ status: "draft", is_public: false, review_status: "not_submitted", safety_affirmed_at: null });
  }

  it("stores every field of the file, awkward text included, as a private draft", async () => {
    const key = newKey();
    const input = exampleWith(
      { key, title: "It's $$ a \"test\" \\ of 100% café 🐈", play_mode: "team_self_select", min_team_size: 2, max_teams: 4, meta: { daylight_only: true, clue_delivery: "random_order" } },
      { index: 1, change: { reading_check: { questions: [{ question: "Who is Ember?", options: ["A terrier", "A cat"], correct_answer: "A terrier" }] }, fact_sources: [{ visited: "2026-12-01", fact: "Ember's spout." }] } }
    );
    const result = await run(input);
    expect(result, result.output).toMatchObject({ outcome: "created", huntId: idOf(key) });
    await expectStored(planHunt(parsed(input)));
  });

  it("is safe to rerun: no change does nothing, a change replaces the stops", async () => {
    const key = newKey();
    const first = exampleWith({ key });
    expect((await run(first)).outcome).toBe("created");
    const before = await snapshot(idOf(key));
    expect((await run(first)).outcome).toBe("unchanged");
    expect(await snapshot(idOf(key))).toEqual(before);

    const second = exampleWith({ key, title: "Second go", stops: exampleJson().stops.slice(0, 3).reverse() });
    expect((await run(second)).outcome).toBe("updated");
    await expectStored(planHunt(parsed(second)));
    expect((await run(second)).outcome).toBe("unchanged");
    expect(await one(`SELECT count(*)::int AS n FROM public.locations l JOIN public.finds f ON f.location_id = l.id WHERE f.hunt_id = '${idOf(key)}' AND l.deleted_at IS NULL`)).toEqual({ n: 3 });
  });

  it("leaves a copy of the hunt, and the rows it shares, alone", async () => {
    const key = newKey();
    await run(exampleWith({ key }));
    const copy = randomUUID();
    await query(`DO $$ BEGIN
      INSERT INTO public.hunts (id, title, metadata, created_by, source_template_id)
        SELECT '${copy}', title || ' (Copy)', metadata, created_by, id FROM public.hunts WHERE id = '${idOf(key)}';
      INSERT INTO public.finds (hunt_id, location_id, task_id, primer_id, sort_order, clue_text, metadata)
        SELECT '${copy}', location_id, task_id, primer_id, sort_order, clue_text, metadata FROM public.finds WHERE hunt_id = '${idOf(key)}'; END $$`);
    const before = await snapshot(copy);
    expect((await run(exampleWith({ key, title: "Changed" }))).outcome).toBe("updated");
    expect(await snapshot(copy)).toEqual(before);
    expect(await one(`SELECT count(*)::int AS n FROM public.finds f JOIN public.locations l ON l.id = f.location_id JOIN public.tasks t ON t.id = f.task_id
      WHERE f.hunt_id = '${copy}' AND l.deleted_at IS NULL AND t.deleted_at IS NULL`)).toEqual({ n: 4 });
    // An edit to the copy's rows is not an edit to the original, which has its own by now.
    await query(`UPDATE public.locations SET name = 'Renamed' WHERE id = (SELECT location_id FROM public.finds WHERE hunt_id = '${copy}' AND sort_order = 0)`);
    expect((await run(exampleWith({ key, title: "Changed again" }))).outcome).toBe("updated");
  });

  it.each<[state: string, change: (id: string) => string, reason: string]>([
    ["published", (id) => `UPDATE public.hunts SET status = 'published' WHERE id = '${id}'`, "no longer a draft"],
    ["edited", (id) => `UPDATE public.hunts SET title = 'Edited by hand' WHERE id = '${id}'`, "edited in the app"],
    ["given a new challenge", (id) => `UPDATE public.tasks SET title = 'Edited' WHERE id = (SELECT task_id FROM public.finds WHERE hunt_id = '${id}' AND sort_order = 1)`, "edited in the app"],
    ["given another stop", (id) => `INSERT INTO public.finds (hunt_id, sort_order) VALUES ('${id}', 9)`, "edited in the app"],
    ["deleted", (id) => `UPDATE public.hunts SET deleted_at = now() WHERE id = '${id}'`, "deleted in the app"],
    ["made some other way", (id) => `UPDATE public.hunts SET metadata = metadata - 'hunt_file' WHERE id = '${id}'`, "not created by this command"],
    ["handed to someone else", (id) => `UPDATE public.hunts SET created_by = '${TEACHER}' WHERE id = '${id}'`, "another owner"],
    ["played", (id) => `INSERT INTO public.play_sessions (hunt_id, user_id) VALUES ('${id}', '${ADMIN}')`, "been played"],
  ])("refuses a hunt that was %s, and changes nothing", async (_state, change, reason) => {
    const key = newKey();
    await run(exampleWith({ key }));
    await query(change(idOf(key)));
    const before = await snapshot(idOf(key));
    const result = await run(exampleWith({ key, title: "Overwrite" }));
    expect(result.outcome).toBe("refused");
    expect(result.output).toContain(reason);
    expect(await snapshot(idOf(key))).toEqual(before);
  });

  it("holds the owner to the app's own rules for creating a hunt", async () => {
    const input = () => exampleWith({ key: newKey() });
    expect((await run(input(), randomUUID())).output).toContain("no user");
    expect((await run(input(), TEEN)).output).toContain("cannot create hunts");
    expect((await run(input(), TEACHER)).output).toContain("creator agreement");
    await query(`INSERT INTO public.legal_acceptances (user_id, document, version, method) VALUES ('${TEACHER}', 'creator_agreement', '2099-01-01', 'creator_first_hunt')`);
    expect((await run(input(), TEACHER)).outcome).toBe("created");
    await query(`UPDATE public.users SET status = 'suspended' WHERE id = '${TEACHER}'`);
    expect((await run(input(), TEACHER)).output).toContain("not active");
  });

  it("leaves nothing behind when the last stop fails, on a first import or an update", async () => {
    const key = newKey();
    const broken = (input: Json): string => {
      const plan = planHunt(parsed(input));
      const stops = plan.stops.map((s, i) => (i === 3 ? { ...s, task: { ...s.task, challenge_type: "riddle" as never } } : s));
      return buildImportSql({ plan: { ...plan, stops, fingerprint: "f".repeat(64) }, ownerId: ADMIN, runId: "broken" });
    };
    const before = await totals();
    await expect(query(broken(exampleWith({ key })))).rejects.toThrow("tasks_challenge_type_check");
    expect(await totals()).toEqual(before);

    await run(exampleWith({ key }));
    const [kept, count] = [await snapshot(idOf(key)), await totals()];
    await expect(query(broken(exampleWith({ key, title: "Broken" })))).rejects.toThrow("tasks_challenge_type_check");
    expect(await snapshot(idOf(key))).toEqual(kept);
    expect(await totals()).toEqual(count);
  });
});
