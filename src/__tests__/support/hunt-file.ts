import { readFileSync } from "node:fs";
import path from "node:path";
import { parseHuntFile, type HuntFile } from "@/lib/hunts/file/schema";

type Json = Record<string, unknown>;

export const EXAMPLE_PATH = path.resolve(__dirname, "../../../docs/examples/lantern-row.hunt.json");

/** A fresh copy of the example hunt's JSON, so a test can change it freely. */
export function exampleJson(): Json & { stops: Json[] } {
  return JSON.parse(readFileSync(EXAMPLE_PATH, "utf8"));
}

/** The example with hunt fields replaced, and one stop changed when `stop` is given. */
export function exampleWith(change: Json, stop?: { index: number; change: Json }): Json {
  const base = exampleJson();
  const stops = base.stops.map((s, i) => (stop && i === stop.index ? { ...s, ...stop.change } : s));
  return { ...base, stops, ...change };
}

export function parsed(input: unknown): HuntFile {
  const result = parseHuntFile(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.file;
}
