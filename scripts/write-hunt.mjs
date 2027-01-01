#!/usr/bin/env node
/**
 * Writes a hunt with an AI agent or a person (docs/HUNT_WRITER.md). The script
 * plans and checks; it never calls an AI, the network or the database.
 *
 *   node scripts/write-hunt.mjs start --pack byu-provo --stops 5 --minutes 45 --seed 7
 *   node scripts/write-hunt.mjs check hunt-runs/<key>
 *
 * `start` makes a folder with brief.md. The writer saves writing.json there.
 * `check` turns it into hunt.json and says what to fix.
 * Exit code: 0 done, 1 no plan fits or something must be fixed, 2 the command or a file is wrong.
 * Needs Node 22.15+ and `npm ci`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { printReport } from "./check-hunt-quality.mjs";
import { loadAppModule } from "./lib/load-app-module.mjs";
import { readPlacePack } from "./lib/read-place-pack.mjs";

const RUNS = "hunt-runs";
const USAGE = `Usage:
  node scripts/write-hunt.mjs start --pack byu-provo --stops 5 --minutes 45 --seed 7   (any option of plan-hunt.mjs)
  node scripts/write-hunt.mjs check ${RUNS}/<key>`;

const saveJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

function readJson(file) {
  if (!existsSync(file)) throw new Error(`${file} isn't there.`);
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`);
  }
}

async function start(args) {
  const { parsePlanArgs } = await loadAppModule("lib/hunts/planner/options.ts");
  const parsed = parsePlanArgs(args);
  if (!parsed.ok) throw new Error(`${parsed.error}\n\n${USAGE}`);
  const { planHunts, describePlan, writerBrief } = await loadAppModule("lib/hunts/planner/index.ts");
  const result = planHunts(await readPlacePack(parsed.options.pack), parsed.options.request, parsed.options.count);
  if (!result.ok) {
    console.error(result.error);
    return 1;
  }
  for (const plan of result.plans) {
    const dir = path.join(RUNS, plan.key);
    mkdirSync(dir, { recursive: true });
    saveJson(path.join(dir, "plan.json"), plan);
    writeFileSync(path.join(dir, "plan.txt"), `${describePlan(plan).join("\n")}\n`);
    writeFileSync(path.join(dir, "brief.md"), writerBrief(plan));
    console.log(`${dir}\n  1. Read brief.md and write the whole hunt to writing.json in that folder.\n  2. node scripts/write-hunt.mjs check ${dir.replaceAll("\\", "/")}`);
  }
  return 0;
}

async function check(args) {
  const [dir] = args;
  if (args.length !== 1 || dir.startsWith("--")) throw new Error(USAGE);
  const { fillPlan } = await loadAppModule("lib/hunts/planner/index.ts");
  const { checkHunt, normalizeHunt } = await loadAppModule("lib/hunts/quality/index.ts");
  const { qualityInput } = await loadAppModule("lib/hunts/file/plan.ts");
  const plan = readJson(path.join(dir, "plan.json"));
  const filled = fillPlan(plan, readJson(path.join(dir, "writing.json")));
  if (!filled.ok) {
    console.error(`writing.json doesn't fit the plan:\n${filled.errors.map((e) => `- ${e}`).join("\n")}`);
    return 1;
  }
  const normalized = normalizeHunt(qualityInput(filled.file));
  if (!normalized.ok) throw new Error(normalized.errors.join("\n"));
  const report = checkHunt(normalized.draft);
  const huntPath = path.join(dir, "hunt.json");
  saveJson(huntPath, filled.file);
  printReport(report);
  console.log("\n  Before anyone plays it, at each place");
  for (const stop of plan.stops) for (const item of stop.walkChecks) console.log(`  - Stop ${stop.number} ${item}`);
  console.log(`\nSaved ${huntPath}`);
  return report.status === "fail" ? 1 : 0;
}

const COMMANDS = { start, check };

try {
  const [command, ...args] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, command ?? "")) throw new Error(USAGE);
  process.exitCode = await COMMANDS[command](args);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
