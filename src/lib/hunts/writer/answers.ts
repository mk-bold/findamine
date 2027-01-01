import { z } from "zod";
import type { PlannedHunt, PlannedStop } from "@/lib/hunts/planner";
import { WRONG_ANSWERS } from "@/lib/hunts/planner/limits";
import { MAX_CLAIMS, PREMISES, VOICE_SAMPLES } from "./limits";
import type { Piece } from "./types";

/** The JSON each kind of piece must come back as, and how the prompt shows it. */

const text = z.string().trim().min(1);

const premise = z.object({ line: text, narrator: text, voice: text, other: text, object: text, truth: text, last_act: text }).strict();
const frame = z.object({ title: text, description: text, theme: text, narrative: text }).strict();
const clue = z.object({ clue: text, hints: z.array(text).length(2) }).strict();
const solve = z.object({ place: text, sure: z.enum(["guess", "likely", "certain"]), because: text }).strict();
const BREAKS = ["can't say what was learned", "can't say why they go there", "contradicts an earlier stop", "quibble"] as const;
const HARMS = ["false fact", "wrong thing to look for", "feelings or words given to a real person", "none"] as const;
const yesNo = z.enum(["yes", "no"]);

function challengeSchema({ answer }: PlannedStop) {
  const base = { task_title: text, question: text, challenge_hints: z.array(text).length(3) };
  const primer = z.object({ title: text, text }).strict();
  switch (answer.kind) {
    case "open":
      return z.object(base).strict();
    case "number":
      return z.object({ primer, ...base, unit: text }).strict();
    case "words":
      return z.object({ primer, ...base, correct_answer: text, wrong_answers: z.array(text).length(WRONG_ANSWERS) }).strict();
    case "order":
      return z.object({ primer, ...base, labels: z.object(Object.fromEntries(answer.events.map((e) => [e.factId, text]))).strict() }).strict();
  }
}

/** A piece that is written again has the shape of the first one. */
const isAgain = ({ kind }: Piece) => kind === "rewrite" || kind === "correct" || kind === "recast";

function schemaFor(piece: Piece, plan: PlannedHunt): z.ZodType {
  const stops = plan.stops.length;
  const stopNumber = z.number().int().min(1).max(stops);
  if (isAgain(piece)) return schemaFor({ ...piece, kind: piece.edit!.target }, plan);
  switch (piece.kind) {
    case "premises":
      return z.object({ premises: z.array(premise).length(PREMISES) }).strict();
    case "pick":
      return z.object({ pick: z.number().int().min(1).max(PREMISES), why: text }).strict();
    case "voice":
      return z.object({ samples: z.array(text).length(VOICE_SAMPLES), habit: text }).strict();
    case "beats":
      return z.object({ beats: z.array(z.object({ fact: text, said: text, shows: text, so: text }).strict()).length(stops) }).strict();
    case "outline":
      return z.object({ retell: text, breaks: z.array(z.object({ stop: stopNumber, why: text, kind: z.enum(BREAKS) }).strict()).max(stops) }).strict();
    case "frame":
      return frame;
    case "clue":
      return clue;
    case "challenge":
      return challengeSchema(plan.stops[piece.stop! - 1]);
    case "facts":
      return z.object({ claims: z.array(z.object({ line: text, why: text, harm: z.enum(HARMS) }).strict()).max(MAX_CLAIMS) }).strict();
    case "quiz":
      return z.object({ pick: z.union([text, z.number()]).transform(String), because: text, also_right: z.array(text).max(WRONG_ANSWERS) }).strict();
    case "cold":
      return z.object({ who_wants_what: text, my_job: text, stops: z.array(z.object({ learned: text, clear: yesNo }).strict()).length(stops), ending: text, settled_by_me: yesNo }).strict();
    case "judge":
      return z.object({ liveliest: stopNumber, flattest: stopNumber, line: text, why: text, suggestion: text }).strict();
    case "compare":
      return z.object({ pick: z.enum(["X", "Y"]), why: text }).strict();
    case "fix":
      return z.object({ hints: z.array(text).length(2) }).strict();
    case "solve":
    case "recheck":
      return solve;
    default:
      throw new Error(`No shape for ${piece.kind}.`);
  }
}

/** Models wrap JSON in a code fence or a sentence; take what is between the outer braces. */
function readJson(raw: string): unknown {
  const from = raw.indexOf("{");
  const to = raw.lastIndexOf("}");
  if (from < 0 || to < from) return undefined;
  try {
    return JSON.parse(raw.slice(from, to + 1));
  } catch {
    return undefined;
  }
}

export type ReadAnswer = { ok: true; answer: unknown } | { ok: false; errors: string[] };

export function readAnswer(piece: Piece, plan: PlannedHunt, raw: string): ReadAnswer {
  const value = readJson(raw);
  if (value === undefined) return { ok: false, errors: ["The answer is not valid JSON. Send one JSON object and nothing else; escape any double quotes inside the text."] };
  const parsed = schemaFor(piece, plan).safeParse(value);
  return parsed.success
    ? { ok: true, answer: parsed.data }
    : { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "The answer"}: ${i.message}`) };
}

const repeat = <T>(n: number, value: T): T[] => Array.from({ length: n }, () => value);

function challengeShape({ answer }: PlannedStop): Record<string, unknown> {
  const primer = { title: "...", text: "..." };
  const base = { task_title: "...", question: "...", challenge_hints: repeat(3, "...") };
  switch (answer.kind) {
    case "open":
      return base;
    case "number":
      return { primer, ...base, unit: "..." };
    case "words":
      return { primer, ...base, correct_answer: "...", wrong_answers: repeat(WRONG_ANSWERS, "...") };
    case "order":
      return { primer, ...base, labels: Object.fromEntries(answer.events.map((e) => [e.factId, "..."])) };
  }
}

/** An example of the answer, for the prompt. */
export function answerShape(piece: Piece, plan: PlannedHunt): string {
  const clueShape = { clue: "...", hints: repeat(2, "...") };
  const shape = (kind: string): unknown => {
    switch (kind) {
      case "premises":
        return { premises: repeat(PREMISES, { line: "...", narrator: "...", voice: "...", other: "...", object: "...", truth: "...", last_act: "..." }) };
      case "pick":
        return { pick: 1, why: "..." };
      case "voice":
        return { samples: repeat(VOICE_SAMPLES, "..."), habit: "..." };
      case "beats":
        return { beats: repeat(plan.stops.length, { fact: "...", said: "...", shows: "...", so: "..." }) };
      case "outline":
        return { retell: "...", breaks: [{ stop: 1, why: "...", kind: BREAKS.join(" | ") }] };
      case "frame":
        return { title: "...", description: "...", theme: "...", narrative: "..." };
      case "clue":
        return clueShape;
      case "challenge":
        return challengeShape(plan.stops[piece.stop! - 1]);
      case "facts":
        return { claims: [{ line: "...", why: "...", harm: HARMS.join(" | ") }] };
      case "quiz":
        return { pick: "...", because: "...", also_right: [] };
      case "cold":
        return { who_wants_what: "...", my_job: "...", stops: repeat(plan.stops.length, { learned: "...", clear: "yes | no" }), ending: "...", settled_by_me: "yes | no" };
      case "judge":
        return { liveliest: 1, flattest: 2, line: "...", why: "...", suggestion: "..." };
      case "compare":
        return { pick: "X", why: "..." };
      case "fix":
        return { hints: repeat(2, "...") };
      case "solve":
      case "recheck":
        return { place: "...", sure: "guess | likely | certain", because: "..." };
    }
  };
  return JSON.stringify(shape(isAgain(piece) ? piece.edit!.target : piece.kind), null, 2);
}
