import { z } from "zod";
import { HUNT_FILE_VERSION, parseHuntFile, type ParseHuntFileResult } from "@/lib/hunts/file/schema";
import { WRONG_ANSWERS } from "./limits";
import type { PlannedHunt, PlannedStop } from "./types";

/**
 * Puts a writer's words into a plan and returns a hunt file
 * (docs/HUNT_FILE_FORMAT.md). The writer supplies only what is below; places,
 * answers, sources, safety notes and times always come from the plan.
 */

const text = z.string().trim().min(1);

const stopWriting = z
  .object({
    clue: text,
    hints: z.array(text).length(2),
    primer: z.object({ title: text, text }).strict().optional(),
    task_title: text,
    question: text,
    challenge_hints: z.array(text).length(3),
    /** numeric_entry */
    unit: text.optional(),
    /** multiple_choice */
    correct_answer: text.optional(),
    wrong_answers: z.array(text).length(WRONG_ANSWERS).optional(),
    /** sorting_ordering: a short name for each event, by fact id. The play screen splits a saved order at commas. */
    labels: z.record(text.refine((label) => !label.includes(","), "must not contain a comma")).optional(),
  })
  .strict();

const huntWriting = z.object({ title: text, description: text, theme: text, narrative: text, stops: z.array(stopWriting) }).strict();

export type HuntWriting = z.infer<typeof huntWriting>;
export type StopWriting = z.infer<typeof stopWriting>;

/** What this stop's kind of answer needs, and nothing it has no use for. */
function slotErrors({ answer, number }: PlannedStop, writing: StopWriting): string[] {
  const needed: Record<typeof answer.kind, Array<keyof StopWriting>> = {
    open: [],
    number: ["primer"],
    words: ["primer", "correct_answer", "wrong_answers"],
    order: ["primer", "labels"],
  };
  const optional: Array<keyof StopWriting> = answer.kind === "number" ? ["unit"] : [];
  const needs = needed[answer.kind];
  const ids = answer.kind === "order" ? answer.events.map((e) => e.factId) : [];
  const labelled = Object.keys(writing.labels ?? {});
  return [
    ...needs.filter((key) => writing[key] === undefined).map((key) => `stops[${number - 1}].${key}: this stop needs it`),
    ...(["primer", "unit", "correct_answer", "wrong_answers", "labels"] as const)
      .filter((key) => writing[key] !== undefined && !needs.includes(key) && !optional.includes(key))
      .map((key) => `stops[${number - 1}].${key}: this stop has no use for it`),
    ...(answer.kind === "order" && writing.labels && [...labelled].sort().join() !== [...ids].sort().join()
      ? [`stops[${number - 1}].labels: needs exactly these: ${ids.join(", ")}`]
      : []),
  ];
}

function graded({ answer }: PlannedStop, writing: StopWriting): { content: Record<string, unknown>; items: string[] } {
  switch (answer.kind) {
    case "open":
      return { content: {}, items: [] };
    case "number":
      return { content: { correct_answer: answer.value, ...(writing.unit ? { unit: writing.unit } : {}) }, items: [] };
    case "words": {
      const wrong = writing.wrong_answers ?? [];
      const options = [...wrong.slice(0, answer.position), writing.correct_answer, ...wrong.slice(answer.position)];
      return { content: { options, correct_answer: writing.correct_answer }, items: [] };
    }
    case "order": {
      const order = answer.events.map((e) => writing.labels?.[e.factId] ?? "");
      return {
        content: { items: answer.shown.map((i) => order[i]), correct_order: order },
        // The dates players work from, in the order shown, so the list itself isn't the answer.
        items: answer.shown.map((i) => `${order[i]}: ${answer.events[i].year}`),
      };
    }
  }
}

function fillStop(stop: PlannedStop, writing: StopWriting): Record<string, unknown> {
  const { content, items } = graded(stop, writing);
  return {
    ...stop.file,
    clue: writing.clue,
    hints: [...writing.hints, `${stop.file.place}.`],
    ...(writing.primer ? { primer: { ...writing.primer, items } } : {}),
    task_title: writing.task_title,
    content: { question: writing.question, hints: writing.challenge_hints, ...content },
  };
}

/** ODbL asks for the credit wherever the pins are shown, and the description is the one text every player sees. */
function credit({ attribution }: PlannedHunt): string {
  return attribution
    .filter((a) => a.license.startsWith("ODbL"))
    .map((a) => ` ${a.text}: ${a.url}`)
    .join("");
}

export function fillPlan(plan: PlannedHunt, input: unknown): ParseHuntFileResult {
  const parsed = huntWriting.safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "The writing"}: ${i.message}`) };
  const { stops, title, description, theme, narrative } = parsed.data;
  if (stops.length !== plan.stops.length) return { ok: false, errors: [`stops: the plan has ${plan.stops.length}, the writing has ${stops.length}`] };
  const errors = plan.stops.flatMap((stop, i) => slotErrors(stop, stops[i]));
  if (errors.length > 0) return { ok: false, errors };
  return parseHuntFile({
    format_version: HUNT_FILE_VERSION,
    key: plan.key,
    title,
    description: `${description}${credit(plan)}`,
    audience: plan.request.audience,
    minutes: plan.minutes,
    region: plan.region,
    theme,
    narrative,
    // The route is only short in this order, and a map with the stop on it would leave no clue to solve.
    meta: { clue_delivery: "fixed_order", navigation_help: "medium" },
    stops: plan.stops.map((stop, i) => fillStop(stop, stops[i])),
  });
}
