#!/usr/bin/env node
/**
 * Checks place packs (docs/PLACE_PACKS.md). Reads the files only; no network.
 *
 *   node scripts/check-place-pack.mjs data/place-packs/byu-provo.json
 *
 * Exit code: 0 valid, 1 a pack has errors, 2 a file could not be read.
 * Needs Node 22.18+, which runs TypeScript files directly, and `npm ci`.
 */
import { readFileSync } from "node:fs";
import { checkPlacePack } from "../src/lib/hunts/places/place-pack.ts";

const count = (items) => items.length;

function printReport(file, { pack, errors, warnings }) {
  console.log(`\n${file}: ${count(errors) === 0 ? "VALID" : `${count(errors)} error(s)`}`);
  if (pack) {
    const all = (key) => pack.places.flatMap((p) => p[key]);
    const pins = pack.places.map((p) => p.pin);
    const measured = pins.flatMap((p) => p.crossChecks).flatMap((c) => c.disagreementM ?? []);
    const measuredPins = pins.filter((p) => p.crossChecks.some((c) => c.disagreementM !== null));
    console.log(`  ${count(pack.places)} places, ${count(all("facts"))} facts, ${count(all("oddDetails"))} odd details, ${count(all("visibleThings"))} visible things`);
    console.log(`  ${count(pins.filter((p) => p.status === "walked"))} pins walked; ${count(measuredPins)} measured against a second source, worst ${Math.max(0, ...measured)} m`);
  }
  errors.forEach((e) => console.log(`  ERROR ${e}`));
  warnings.forEach((w) => console.log(`  WARNING ${w}`));
}

const files = process.argv.slice(2);
if (count(files) === 0) {
  console.error("Usage: node scripts/check-place-pack.mjs <pack.json> [more.json]");
  process.exitCode = 2;
}
for (const file of files) {
  try {
    const report = checkPlacePack(JSON.parse(readFileSync(file, "utf8")), new Date().toISOString().slice(0, 10));
    printReport(file, report);
    if (count(report.errors) > 0) process.exitCode ||= 1;
  } catch (error) {
    console.error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
