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
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadAppModule } from "./lib/load-app-module.mjs";

const PACKS = new URL("../data/place-packs/", import.meta.url);

/** "byu-provo", or the path of a pack kept somewhere else. */
function packPath(pack) {
  if (pack.endsWith(".json")) return pack;
  if (!/^[a-z0-9-]+$/.test(pack)) throw new Error(`"${pack}" is not a pack id. Give an id like byu-provo, or the path of a .json file.`);
  return fileURLToPath(new URL(`${pack}.json`, PACKS));
}

async function readPack(name) {
  const { checkPlacePack } = await loadAppModule("lib/hunts/places/place-pack.ts");
  const path = packPath(name);
  const { pack, errors } = checkPlacePack(JSON.parse(readFileSync(path, "utf8")), new Date().toISOString().slice(0, 10));
  if (errors.length > 0) throw new Error(`${path} has errors:\n${errors.join("\n")}`);
  return pack;
}

async function main() {
  const { parsePlanArgs, PLAN_USAGE } = await loadAppModule("lib/hunts/planner/options.ts");
  const parsed = parsePlanArgs(process.argv.slice(2));
  if (!parsed.ok) throw new Error(`${parsed.error}\n\n${PLAN_USAGE}`);
  const { options } = parsed;
  const pack = await readPack(options.pack);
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
