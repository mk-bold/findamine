import { HAZARD_FLAGS, isHazardFlag, normalizeHazardFlags } from "@/lib/safety/hazards";
import type { ChallengeType, TargetAudience } from "@/lib/types/enums";
import { VALID_CHALLENGE_TYPES } from "@/lib/utils/ai-validation";
import type { ChallengeDraft, HuntDraft, PrimerDraft, ReadingQuestionDraft, StopDraft } from "./types";

/**
 * Turns hunt JSON (the shape in supabase/seed/st_george_hunts.sql, plus a few
 * optional keys) into a HuntDraft. Absent values are allowed, because a hunt
 * being written is incomplete; wrongly typed values are refused with the path
 * of each problem.
 */

export type NormalizeResult = { ok: true; draft: HuntDraft } | { ok: false; errors: string[] };

const AUDIENCES: readonly TargetAudience[] = ["kids", "teens", "adults", "family", "all"];

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === undefined) return "nothing";
  if (Array.isArray(value)) return "a list";
  if (value !== null && typeof value === "object") return "an object";
  return JSON.stringify(value);
}

/** Reads typed values and records what was wrong, so one pass reports every problem. */
class Reader {
  constructor(
    private readonly errors: string[],
    private readonly value: Json,
    private readonly path: string
  ) {}

  private at(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  private fail(key: string, wanted: string): void {
    this.errors.push(`${this.at(key)} must be ${wanted}, got ${describe(this.value[key])}`);
  }

  private absent(key: string): boolean {
    return this.value[key] === undefined || this.value[key] === null;
  }

  text(key: string): string {
    if (this.absent(key)) return "";
    const value = this.value[key];
    if (typeof value === "string") return value.trim();
    this.fail(key, "text");
    return "";
  }

  number(key: string): number | null {
    if (this.absent(key)) return null;
    const value = this.value[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    this.fail(key, "a number");
    return null;
  }

  flag(key: string): boolean {
    if (this.absent(key)) return false;
    const value = this.value[key];
    if (typeof value === "boolean") return value;
    this.fail(key, "true or false");
    return false;
  }

  texts(key: string): string[] {
    if (this.absent(key)) return [];
    const value = this.value[key];
    if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.map((v) => v.trim());
    this.fail(key, "a list of text");
    return [];
  }

  choice<T extends string>(key: string, allowed: readonly T[]): T | null {
    const value = this.text(key);
    if (!value) return null;
    if ((allowed as readonly string[]).includes(value)) return value as T;
    this.fail(key, `one of ${allowed.join(", ")}`);
    return null;
  }

  /** An answer key: text or a number, stored as text. */
  answer(key: string): string | null {
    if (this.absent(key)) return null;
    const value = this.value[key];
    if (typeof value === "string") return value.trim() || null;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    this.fail(key, "text, a number or null");
    return null;
  }

  child(key: string): Reader | null {
    if (this.absent(key)) return null;
    const value = this.value[key];
    if (isObject(value)) return new Reader(this.errors, value, this.at(key));
    this.fail(key, "an object");
    return null;
  }

  children(key: string): Reader[] {
    if (this.absent(key)) return [];
    const value = this.value[key];
    if (!Array.isArray(value)) {
      this.fail(key, "a list");
      return [];
    }
    return value.flatMap((entry, i) => {
      if (isObject(entry)) return [new Reader(this.errors, entry, `${this.at(key)}[${i}]`)];
      this.errors.push(`${this.at(key)}[${i}] must be an object, got ${describe(entry)}`);
      return [];
    });
  }

  raw(): Json {
    return this.value;
  }

  refuse(key: string, wanted: string): void {
    this.fail(key, wanted);
  }
}

function readPrimer(stop: Reader): PrimerDraft | null {
  const primer = stop.child("primer");
  if (!primer) return null;
  return { title: primer.text("title"), text: primer.text("text"), items: primer.texts("items") };
}

function readReadingQuestions(stop: Reader): ReadingQuestionDraft[] {
  const check = stop.child("reading_check");
  if (!check || !check.flag("enabled")) return [];
  return check.children("questions").map((q) => ({
    question: q.text("question"),
    options: q.texts("options"),
    correctAnswer: q.answer("correct_answer") ?? "",
  }));
}

function readChallenge(stop: Reader): ChallengeDraft {
  const content = stop.child("content");
  return {
    title: stop.text("task_title"),
    type: stop.choice<ChallengeType>("type", VALID_CHALLENGE_TYPES),
    question: content?.text("question") ?? "",
    options: content?.texts("options") ?? [],
    items: content?.texts("items") ?? [],
    correctOrder: content?.texts("correct_order") ?? [],
    correctAnswer: content?.answer("correct_answer") ?? null,
    hints: content?.texts("hints") ?? [],
    raw: content?.raw() ?? {},
  };
}

function readStop(stop: Reader): StopDraft {
  const flags = stop.texts("hazard_flags");
  if (!flags.every(isHazardFlag)) stop.refuse("hazard_flags", `a list using only ${HAZARD_FLAGS.join(", ")}`);
  return {
    place: stop.text("place"),
    aliases: stop.texts("aliases"),
    lat: stop.number("lat"),
    lng: stop.number("lng"),
    radius: stop.number("radius"),
    locType: stop.text("loc_type") || null,
    safety: stop.text("safety"),
    hazardFlags: normalizeHazardFlags(flags),
    clue: stop.text("clue"),
    hints: stop.texts("hints"),
    primer: readPrimer(stop),
    readingQuestions: readReadingQuestions(stop),
    challenge: readChallenge(stop),
    factSources: stop.texts("fact_sources").filter(Boolean),
  };
}

export function normalizeHunt(input: unknown): NormalizeResult {
  if (!isObject(input)) return { ok: false, errors: [`A hunt must be an object, got ${describe(input)}`] };
  const errors: string[] = [];
  const hunt = new Reader(errors, input, "");
  if (!Array.isArray(input.stops)) errors.push(`stops must be a list, got ${describe(input.stops)}`);
  const draft: HuntDraft = {
    title: hunt.text("title"),
    description: hunt.text("description"),
    audience: hunt.choice<TargetAudience>("audience", AUDIENCES),
    minutes: hunt.number("minutes"),
    region: hunt.text("region"),
    theme: hunt.text("theme"),
    narrative: hunt.text("narrative"),
    shuffled: hunt.child("meta")?.flag("shuffle_stops") ?? false,
    stops: Array.isArray(input.stops) ? hunt.children("stops").map(readStop) : [],
  };
  return errors.length > 0 ? { ok: false, errors } : { ok: true, draft };
}
