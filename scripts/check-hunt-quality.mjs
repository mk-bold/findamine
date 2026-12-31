#!/usr/bin/env node
/**
 * Checks hunts against docs/HUNT_QUALITY_RUBRIC.md.
 *
 *   node scripts/check-hunt-quality.mjs hunt.json          readable report
 *   node scripts/check-hunt-quality.mjs hunt.json --json   machine output
 *
 * The file holds one hunt, a list of hunts, or {"hunts": [...]}. A hunt with a
 * format_version is a hunt file (docs/HUNT_FILE_FORMAT.md) and is read the way
 * import-hunt.mjs reads it.
 * Exit code: 0 no gate failed, 1 a gate failed, 2 the input could not be read.
 *
 * Needs Node 22.15+ and `npm ci`. The checker is the app's own TypeScript,
 * compiled in memory with the repo's typescript package.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadAppModule } from "./lib/load-app-module.mjs";

function readHunts(path) {
  const data = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.hunts) ? data.hunts : [data];
}

/** Reads one hunt: a hunt file through its own format first, anything else as it is. */
async function huntReader(normalizeHunt) {
  const { parseHuntFile } = await loadAppModule("lib/hunts/file/schema.ts");
  const { qualityInput } = await loadAppModule("lib/hunts/file/plan.ts");
  return (hunt) => {
    if (hunt?.format_version === undefined) return normalizeHunt(hunt);
    const parsed = parseHuntFile(hunt);
    return parsed.ok ? normalizeHunt(qualityInput(parsed.file)) : parsed;
  };
}

const where = (stopIndex) => (stopIndex === null ? "Hunt" : `Stop ${stopIndex + 1}`);

function printFindings(heading, findings) {
  if (findings.length === 0) return;
  console.log(`\n  ${heading}`);
  for (const f of findings) {
    const measured = f.measured === null ? "" : ` (${f.measured})`;
    console.log(`  - ${where(f.stopIndex)} [${f.rule}]${measured}\n      ${f.fix}`);
  }
}

/** Asks each question once, with the stops it applies to. */
function printQuestions(questions) {
  const stopsFor = new Map();
  for (const { id, stopIndex, question } of questions) {
    const line = `[${id}] ${question}`;
    stopsFor.set(line, [...(stopsFor.get(line) ?? []), stopIndex]);
  }
  console.log("\n  Needs a reader");
  for (const [line, stops] of stopsFor) {
    const who = stops.length === 1 ? where(stops[0]) : `Stops ${stops.map((s) => s + 1).join(", ")}`;
    console.log(`  - ${who} ${line}`);
  }
}

const STATUS = {
  fail: "FAIL: at least one gate failed",
  needs_review: "NEEDS REVIEW: no gate failed, but code could not confirm everything",
  pass: "PASS: every gate passed",
};

export function printReport(report) {
  const bySeverity = (severity) => report.findings.filter((f) => f.severity === severity);
  console.log(`\n${report.title || "(untitled hunt)"}`);
  console.log(`  ${STATUS[report.status]}`);
  console.log(`  Playability ${report.playability.score ?? "n/a"}/100   Personality ${report.personality.score ?? "n/a"}/100 (text signs only)`);
  printFindings("Must fix", bySeverity("gate"));
  printFindings("Would raise a score", bySeverity("score"));
  printFindings("Worth knowing", bySeverity("info"));
  printQuestions(report.needsJudge);
}

async function main() {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith("--"));
  const unknown = args.filter((a) => a.startsWith("--") && a !== "--json");
  if (files.length !== 1 || unknown.length > 0) {
    throw new Error("Usage: node scripts/check-hunt-quality.mjs <hunts.json> [--json]");
  }
  const { checkHunt, normalizeHunt } = await loadAppModule("lib/hunts/quality/index.ts");
  const hunts = readHunts(files[0]).map(await huntReader(normalizeHunt));
  if (hunts.length === 0) throw new Error("The file holds no hunts.");
  const errors = hunts.flatMap((h, i) => (h.ok ? [] : h.errors.map((e) => `Hunt ${i + 1}: ${e}`)));
  if (errors.length > 0) throw new Error(`The hunt JSON is not valid.\n${errors.join("\n")}`);

  const reports = hunts.map((h) => checkHunt(h.draft));
  if (args.includes("--json")) console.log(JSON.stringify(reports, null, 2));
  else reports.forEach(printReport);
  return reports.some((r) => r.status === "fail") ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
