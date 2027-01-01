import { parseArgs } from "node:util";
import { WALK_METERS } from "@/lib/hunts/quality/thresholds";
import type { TargetAudience } from "@/lib/types/enums";
import type { PlanRequest } from "./types";

/** The command line of scripts/plan-hunt.mjs. */

export const PLAN_USAGE = `Usage:
  node scripts/plan-hunt.mjs --pack <id or file.json> --stops <4-8> --minutes <n> --seed <n>
      [--start <place>] [--exclude <place,place>] [--include <place,place>]
      [--audience adults] [--count <n>] [--json]

  --start     begin at this place
  --exclude   leave these places out
  --include   allow these places even though the pack puts them on hold
  --count     this many plans, each with at least two different places
  --json      the full plans, for other programs`;

export interface PlanOptions {
  pack: string;
  count: number;
  json: boolean;
  request: PlanRequest;
}

export type ParsePlanArgsResult = { ok: true; options: PlanOptions } | { ok: false; error: string };

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });
const ids = (values: readonly string[] | undefined) =>
  [...new Set((values ?? []).flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean))];

const isAudience = (value: string): value is TargetAudience => Object.hasOwn(WALK_METERS, value);

function read(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    options: {
      pack: { type: "string" },
      stops: { type: "string" },
      minutes: { type: "string" },
      seed: { type: "string" },
      start: { type: "string" },
      exclude: { type: "string", multiple: true },
      include: { type: "string", multiple: true },
      audience: { type: "string", default: "adults" },
      count: { type: "string", default: "1" },
      json: { type: "boolean", default: false },
    },
  }).values;
}

export function parsePlanArgs(argv: readonly string[]): ParsePlanArgsResult {
  let values: ReturnType<typeof read>;
  try {
    values = read(argv);
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error));
  }
  const { pack, audience, start, json } = values;
  if (!pack) return refuse("Say which pack to use with --pack.");
  if (!isAudience(audience)) return refuse(`--audience must be one of ${Object.keys(WALK_METERS).join(", ")}.`);
  const numbers = { stops: values.stops, minutes: values.minutes, seed: values.seed, count: values.count };
  const bad = Object.entries(numbers).find(([, v]) => v === undefined || !/^\d+$/.test(v));
  if (bad) return refuse(`--${bad[0]} needs a whole number.`);
  const { stops, minutes, seed, count } = numbers;
  const request: PlanRequest = {
    seed: Number(seed),
    stops: Number(stops),
    minutes: Number(minutes),
    audience,
    start: start ?? null,
    exclude: ids(values.exclude),
    include: ids(values.include),
  };
  return { ok: true, options: { pack, count: Number(count), json, request } };
}
