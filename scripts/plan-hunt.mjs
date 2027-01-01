#!/usr/bin/env node
/**
 * Plans hunts from a place pack (docs/HUNT_PLANNER.md). Reads one local file; no
 * network, database or AI.
 *
 *   node scripts/plan-hunt.mjs --pack byu-provo --stops 5 --minutes 45 --seed 7
 *
 * Exit code: 0 done, 1 no plan fits, 2 the command or the pack is wrong.
 * Needs Node 22.15+ and `npm ci`.
 */
import { loadAppModule } from "./lib/load-app-module.mjs";
import { readPlacePack } from "./lib/read-place-pack.mjs";

async function main() {
  const { parsePlanArgs, PLAN_USAGE } = await loadAppModule("lib/hunts/planner/options.ts");
  const parsed = parsePlanArgs(process.argv.slice(2));
  if (!parsed.ok) throw new Error(`${parsed.error}\n\n${PLAN_USAGE}`);
  const { options } = parsed;
  const pack = await readPlacePack(options.pack);
  const { planHunts, describePlan } = await loadAppModule("lib/hunts/planner/index.ts");
  const result = planHunts(pack, options.request, options.count);
  if (!result.ok) {
    console.error(result.error);
    return 1;
  }
  if (options.json) console.log(JSON.stringify({ plans: result.plans }, null, 2));
  else console.log(result.plans.map((plan) => describePlan(plan).join("\n")).join("\n\n----\n\n"));
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
