#!/usr/bin/env node
/**
 * Imports one hunt file (docs/HUNT_FILE_FORMAT.md) as a DRAFT hunt.
 *
 *   node scripts/import-hunt.mjs hunt.json          check it and show the plan
 *   node scripts/import-hunt.mjs hunt.json --write --owner <user id> --project-ref <ref>
 *
 * Exit code: 0 done, 1 refused or failed, 2 the command or the file is wrong.
 * Needs Node 22.15+ and `npm ci`. Writing also needs `npx supabase login`.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { printReport } from "./check-hunt-quality.mjs";
import { loadAppModule } from "./lib/load-app-module.mjs";
import { supabaseQuery } from "./lib/supabase-query.mjs";

const EXIT = { invalid: 2, refused: 1, failed: 1 };

/** The free map server turns away quick repeats, so wait longer before each new try. */
const MAP_RETRY_MS = [5_000, 15_000, 30_000];
const MAP_TIMEOUT_MS = 15_000;

/** Wraps the app's pin check so that a busy map server doesn't refuse a good hunt. */
function patientPinCheck(check) {
  return async (lat, lng) => {
    let result = await check(lat, lng, { timeoutMs: MAP_TIMEOUT_MS });
    for (const wait of MAP_RETRY_MS) {
      if (result.status !== "unavailable") break;
      await pause(wait);
      result = await check(lat, lng, { timeoutMs: MAP_TIMEOUT_MS });
    }
    return result;
  };
}

async function main() {
  const { USAGE, parseImportArgs } = await loadAppModule("lib/hunts/file/options.ts");
  const args = parseImportArgs(process.argv.slice(2));
  if (!args.ok) throw new Error(`${args.error}\n\n${USAGE}`);
  const { options } = args;
  const input = JSON.parse(readFileSync(options.file, "utf8").replace(/^\uFEFF/, ""));

  const { importHunt } = await loadAppModule("lib/hunts/file/import.ts");
  const { checkStopLocationOsm } = await loadAppModule("lib/safety/osm-stop-check.ts");
  const offline = async () => {
    throw new Error("A dry run has no database.");
  };
  const { outcome } = await importHunt(input, options, {
    execute: options.mode === "write" ? supabaseQuery(options.target) : offline,
    checkPin: patientPinCheck(checkStopLocationOsm),
    print: (line) => console.log(line),
    showReport: printReport,
    runId: randomUUID(),
  });
  return EXIT[outcome] ?? 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
