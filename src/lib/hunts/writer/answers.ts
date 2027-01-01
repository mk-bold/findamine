import { z } from "zod";
import type { PlannedHunt, PlannedStop } from "@/lib/hunts/planner";
import { WRONG_ANSWERS } from "@/lib/hunts/planner/limits";
import { MAX_CLAIMS, PREMISES, VOICE_SAMPLES } from "./limits";
import type { Piece } from "./types";

/** The JSON each kind of piece must come back as, and how the prompt shows it. */

const text = z.string().trim().min(1);

const premise = z.object({ narrator: text, voice: text, wants: text, stakes: text, running_thing: text, ending: text }).strict();
const clue = z.object({ clue: text, hints: z.array(text).length(2) }).strict();
const solve = z.object({ place: text, sure: z.enum(["guess", "likely", "certain"]), because: text }).strict();
const phrases = z.array(text).min(3).max(10);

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

function schemaFor(piece: Piece, plan: PlannedHunt): z.ZodType {
  const stops = plan.stops.length;
  const stopNumber = z.number().int().min(1).max(stops);
  switch (piece.kind) {
    case "premises":
      return z.object({ premises: z.array(premise).length(PREMISES) }).strict();
    case "pick":
      return z.object({ pick: z.number().int().min(1).max(PREMISES), why: text }).strict();
    case "voice":
      return z.object({ samples: z.array(text).length(VOICE_SAMPLES), would_say: phrases, would_never_say: phrases, habit: text }).strict();
    case "beats":
      return z
        .object({
          beats: z.array(z.object({ means: text, now: text }).strict()).length(stops),
          planted: z.object({ thing: text, stop: z.number().int().min(1).max(stops - 1), payoff: text }).strict(),
        })
        .strict();
    case "frame":
      return z.object({ title: text, description: text, theme: text, narrative: text }).strict();
    case "clue":
      return clue;
    case "challenge":
      return challengeSchema(plan.stops[piece.stop! - 1]);
    case "facts":
      return z.object({ claims: z.array(z.object({ line: text, why: text, harm: z.enum(["false fact", "wrong thing to look for", "none"]) }).strict()).max(MAX_CLAIMS) }).strict();
    case "rewrite":
    case "correct":
      return piece.edit!.target === "clue" ? clue : challengeSchema(plan.stops[piece.stop! - 1]);
    case "judge":
      return z.object({ liveliest: stopNumber, flattest: stopNumber, line: text, why: text, suggestion: text }).strict();
    case "compare":
      return z.object({ pick: z.enum(["X", "Y"]), why: text }).strict();
    case "fix":
      return z.object({ hints: z.array(text).length(2) }).strict();
    case "solve":
    case "recheck":
      return solve;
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
  const shape = (): unknown => {
    switch (piece.kind) {
      case "premises":
        return { premises: repeat(PREMISES, { narrator: "...", voice: "...", wants: "...", stakes: "...", running_thing: "...", ending: "..." }) };
      case "pick":
        return { pick: 1, why: "..." };
      case "voice":
        return { samples: repeat(VOICE_SAMPLES, "..."), would_say: repeat(8, "..."), would_never_say: repeat(5, "..."), habit: "..." };
      case "beats":
        return { beats: repeat(plan.stops.length, { means: "...", now: "..." }), planted: { thing: "...", stop: 1, payoff: "..." } };
      case "frame":
        return { title: "...", description: "...", theme: "...", narrative: "..." };
      case "clue":
        return clueShape;
      case "challenge":
        return challengeShape(plan.stops[piece.stop! - 1]);
      case "facts":
        return { claims: [{ line: "...", why: "...", harm: "false fact | wrong thing to look for | none" }] };
      case "rewrite":
      case "correct":
        return piece.edit!.target === "clue" ? clueShape : challengeShape(plan.stops[piece.stop! - 1]);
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
  return JSON.stringify(shape(), null, 2);
}
