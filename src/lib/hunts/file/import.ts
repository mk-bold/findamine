import { checkHunt, normalizeHunt, type QualityReport } from "@/lib/hunts/quality";
import type { OsmCheckResult } from "@/lib/safety/osm-stop-check";
import type { ImportOptions, ImportTarget } from "./options";
import { planHunt, qualityInput, type HuntPlan } from "./plan";
import { parseHuntFile, type HuntFile } from "./schema";
import { REFUSED, buildImportSql, buildReadbackSql } from "./sql";

/**
 * Imports one hunt file: check it, show it and, only when asked, write it as a
 * draft. The database, the map check and the screen are passed in, so tests
 * run the whole flow without any of them.
 */

export interface ImportDeps {
  /** Runs one SQL statement on the chosen database and returns its rows. */
  execute: (sql: string) => Promise<Array<Record<string, unknown>>>;
  /** The app's OpenStreetMap pin check (lib/safety/osm-stop-check.ts). */
  checkPin: (lat: number, lng: number) => Promise<OsmCheckResult>;
  print: (line: string) => void;
  showReport: (report: QualityReport) => void;
  runId: string;
}

export type ImportResult =
  /** The file does not match the format. */
  | { outcome: "invalid" }
  /** A gate, the map check or the database said no. Nothing was written. */
  | { outcome: "refused" }
  /** The database could not be reached, or what it holds afterwards is not what was sent. */
  | { outcome: "failed" }
  | { outcome: "dry-run" }
  | { outcome: "created" | "updated" | "unchanged"; huntId: string };

type Write = Extract<ImportOptions, { mode: "write" }>;

function showPlan(plan: HuntPlan, print: ImportDeps["print"]): void {
  const { hunt, stops } = plan;
  const area = `${hunt.center_latitude.toFixed(5)}, ${hunt.center_longitude.toFixed(5)} (${hunt.search_radius_km} km)`;
  print(`\nWhat an import writes`);
  print(`  Hunt     ${hunt.title}`);
  print(`  Id       ${plan.huntId} (from the key "${plan.key}")`);
  print(`  State    draft, not public, not submitted for review`);
  print(`  Players  ${hunt.target_audience}, ${hunt.play_mode}, ${hunt.estimated_duration_min} minutes`);
  print(`  Area     ${area}`);
  print(`  Settings ${JSON.stringify(hunt.metadata)}`);
  stops.forEach(({ location, primer, task, find }, i) => {
    const pin = `${location.latitude}, ${location.longitude}, ${location.radius_meters} m`;
    const sources = find.metadata.hunt_file.fact_sources.length;
    print(`  Stop ${i + 1}   ${location.name} (${pin})`);
    print(`           ${task.challenge_type}: ${task.title}; ${primer ? "primer" : "no primer"}; ${find.clue_hints.length} hints; ${sources} sources`);
  });
}

/** Runs the quality checker. True when no must-pass rule is broken. */
function passesGates(file: HuntFile, { print, showReport }: ImportDeps): boolean {
  const normalized = normalizeHunt(qualityInput(file));
  if (!normalized.ok) {
    normalized.errors.forEach((error) => print(`  - ${error}`));
    return false;
  }
  const report = checkHunt(normalized.draft);
  showReport(report);
  return report.status !== "fail";
}

/** The map check the app runs when a stop is saved. Here an unreachable map refuses: a rerun costs nothing. */
async function pinProblems(plan: HuntPlan, checkPin: ImportDeps["checkPin"]): Promise<string[]> {
  const problems: string[] = [];
  // One at a time: the map server is a shared, free service.
  for (const [i, { location }] of plan.stops.entries()) {
    const { status, blocks, warnings } = await checkPin(location.latitude, location.longitude);
    const at = `Stop ${i + 1} (${location.name})`;
    if (status === "unavailable") problems.push(`${at}: OpenStreetMap could not be reached to check the pin. Try again in a few minutes.`);
    problems.push(...blocks.map((block) => `${at}: ${block.message}`));
    if (!location.safety_notes) problems.push(...warnings.map((warning) => `${at}: ${warning.message}`));
  }
  return problems;
}

const describeTarget = (target: ImportTarget): string =>
  target.kind === "project" ? `${target.host} (Supabase project ${target.ref})` : `${target.host} (local scratch database)`;

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Reads the draft back and says what this run did, or null when it is not what was sent. */
async function confirm(plan: HuntPlan, { execute, runId }: ImportDeps): Promise<"created" | "updated" | "unchanged" | null> {
  const [row] = await execute(buildReadbackSql(plan.huntId));
  const isDraft = row?.status === "draft" && row.is_public === false && row.review_status === "not_submitted";
  if (!isDraft || row.stops !== plan.stops.length) return null;
  if (row.run_id !== runId) return "unchanged";
  return row.revision === 1 ? "created" : "updated";
}

const DONE = {
  created: "Created the draft.",
  updated: "Replaced the earlier draft with this version.",
  unchanged: "The draft already matches this file. Nothing was written.",
};

async function write(plan: HuntPlan, { ownerId, target }: Write, deps: ImportDeps): Promise<ImportResult> {
  const { print, execute, checkPin, runId } = deps;
  print(`\nWriting to ${describeTarget(target)}\n  Owner    ${ownerId}`);
  const problems = await pinProblems(plan, checkPin);
  if (problems.length > 0) {
    print("\nRefused by the map check. Nothing was written.");
    problems.forEach((problem) => print(`  - ${problem}`));
    return { outcome: "refused" };
  }
  try {
    await execute(buildImportSql({ plan, ownerId, runId }));
  } catch (error) {
    const message = errorText(error);
    print(`\n${message}`);
    if (message.includes(REFUSED)) {
      print("Nothing was written.");
      return { outcome: "refused" };
    }
    print("The import did not finish. It is all or nothing, so no part of a hunt is left behind; run it again to be sure where it stands.");
    return { outcome: "failed" };
  }
  try {
    const outcome = await confirm(plan, deps);
    if (outcome) {
      print(`\n${DONE[outcome]} Open it at /dashboard/hunts/${plan.huntId}`);
      return { outcome, huntId: plan.huntId };
    }
    print("\nThe import ran, but the draft read back is not what was sent. Look at the hunt before using it.");
  } catch (error) {
    print(`\nThe import ran, but reading it back failed: ${errorText(error)}`);
  }
  return { outcome: "failed" };
}

export async function importHunt(input: unknown, options: ImportOptions, deps: ImportDeps): Promise<ImportResult> {
  const { print } = deps;
  const parsed = parseHuntFile(input);
  if (!parsed.ok) {
    print("The file does not match the hunt file format:");
    parsed.errors.forEach((error) => print(`  - ${error}`));
    return { outcome: "invalid" };
  }
  if (!passesGates(parsed.file, deps)) {
    print("\nRefused: fix everything under \"Must fix\" first. Nothing was written.");
    return { outcome: "refused" };
  }
  const plan = planHunt(parsed.file);
  showPlan(plan, print);
  if (options.mode === "write") return write(plan, options, deps);
  print("\nDry run. Nothing was written, and the map check runs only with --write.");
  return { outcome: "dry-run" };
}
