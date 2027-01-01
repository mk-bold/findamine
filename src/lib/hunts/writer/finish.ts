import { fillPlan } from "@/lib/hunts/planner";
import { qualityInput } from "@/lib/hunts/file/plan";
import type { HuntFile } from "@/lib/hunts/file/schema";
import { checkHunt, normalizeHunt, type QualityReport } from "@/lib/hunts/quality";
import { wholeHuntNotes } from "./checks";
import { surveyRun } from "./survey";
import type { Run, SolveResult, Submission, Survey } from "./types";

/** Joins the pieces into a hunt file and writes the report that goes with it. */

export type FinishResult = { ok: true; file: HuntFile; report: string } | { ok: false; error: string };

const HOPELESS = new Set(["only when named", "unknown"]);

function solveLine({ stop, solved, giveaway, guesses }: SolveResult): string {
  const wrong = solved === "from the clue" ? [] : guesses.filter((g, i) => i < guesses.length - 1 || HOPELESS.has(solved));
  return `- Stop ${stop}: ${solved}${giveaway ? ", and the reader was certain at once: check that it isn't a giveaway" : ""}${wrong.length > 0 ? `. Wrong guesses: ${[...new Set(wrong)].join("; ")}` : ""}`;
}

function peopleLines(run: Run, survey: Survey, quality: QualityReport): string[] {
  const { plan } = run;
  const flagged = survey.pieces.flatMap(({ piece, outcome }) => {
    if (outcome.state === "stuck") return [`${piece.id}: no usable answer in ${outcome.tries} tries.`];
    return outcome.state === "done" ? outcome.flags.map((n) => `${piece.id}: let through with this note: ${n.text}`) : [];
  });
  const unsolved = survey.solves.filter((s) => HOPELESS.has(s.solved)).map((s) => `Stop ${s.stop}: a reader could not place it from the clue and two hints.`);
  const doubted = survey.doubts.map((d) => `Stop ${d.stop}: ${d.problem} ${d.settled ? "(Written again and read again. Check that the later stops still agree with it.)" : "(NOT PUT RIGHT.)"}`);
  const repeats = wholeHuntNotes(plan, survey.story).map((n) => `Stop ${n.stop}: ${n.text}`);
  const questions = quality.needsJudge.map((q) => `${q.stopIndex === null ? "Hunt" : `Stop ${q.stopIndex + 1}`}: ${q.question}`);
  return [
    "## Needs a person",
    "",
    "Code compares words, not meaning. Read every stop against its facts in the plan before anyone plays it.",
    "",
    ...[...flagged, ...doubted, ...unsolved, ...repeats, ...quality.findings.filter((f) => f.severity === "gate").map((f) => f.fix)].map((l) => `- ${l}`),
    ...[...new Set(questions)].map((l) => `- [ ] ${l}`),
    "",
    "## Needs a walk",
    "",
    ...plan.stops.flatMap((s) => [
      ...s.walkChecks.map((c) => `- [ ] Stop ${s.number}, ${s.file.place}: ${c}`),
      ...(s.accessNotes ? [`- Stop ${s.number}, access: ${s.accessNotes}`] : []),
    ]),
  ];
}

function buildReport(run: Run, submissions: readonly Submission[], survey: Survey, quality: QualityReport, file: HuntFile): string {
  const tries = survey.pieces.map(({ piece, outcome }) => ({ id: piece.id, tries: outcome.tries }));
  const again = tries.filter((t) => t.tries > 1);
  const people = submissions.filter((s) => s.by === "person" && s.accepted).map((s) => s.piece);
  return [
    `# ${file.title}`,
    "",
    `Plan ${run.plan.key}, ${file.stops.length} stops, about ${file.minutes} minutes.`,
    `${tries.length} pieces, ${tries.reduce((n, t) => n + t.tries, 0)} answers from the model.`,
    ...(again.length > 0 ? [`More than one try: ${again.map((t) => `${t.id} (${t.tries})`).join(", ")}.`] : []),
    ...(people.length > 0 ? [`Written by a person: ${[...new Set(people)].join(", ")}.`] : []),
    `In one sentence: ${survey.story.premise?.line ?? ""}`,
    `Quality checker: ${quality.status}, playability ${quality.playability.score}, personality ${quality.personality.score} (text signs only).`,
    "",
    ...peopleLines(run, survey, quality),
    "",
    "## Can the clues be solved?",
    "",
    "A reader saw only the clue, then each hint, and the names of every place in the pack.",
    "",
    ...survey.solves.map(solveLine),
    "",
    "## What somebody who knew nothing of it understood",
    "",
    ...survey.cold.flatMap(({ round, answer, lost }) => [
      `Reading ${round}${lost.length > 0 ? `, lost at: ${lost.join(", ")}` : ", nothing lost"}`,
      "",
      `- Who wants what: ${answer.who_wants_what}`,
      `- My job: ${answer.my_job}`,
      ...answer.stops.map((s, i) => `- Stop ${i + 1}: ${s.learned}${s.clear === "no" ? " (had to guess)" : ""}`),
      `- How it ended: ${answer.ending} ${answer.settled_by_me === "yes" ? "I settled it." : "I didn't settle it."}`,
      "",
    ]),
    "## What the blind judge changed",
    "",
    ...survey.edits.map((e) => `- ${e.target} ${e.stop}: "${e.line}" (${e.result})`),
    "",
  ].join("\n");
}

export function finishRun(run: Run, submissions: readonly Submission[]): FinishResult {
  const survey = surveyRun(run, submissions);
  const left = survey.pieces.filter((p) => p.outcome.state === "open").map((p) => p.piece.id);
  if (left.length > 0) return { ok: false, error: `Still to do: ${left.join(", ")}.` };
  const { frame, clues, challenges } = survey.story;
  if (!survey.complete || !frame) {
    const stuck = survey.pieces.filter((p) => p.outcome.state === "stuck").map((p) => p.piece.id);
    return { ok: false, error: `A person has to write ${stuck.join(", ")} first: submit it with --person.` };
  }
  const filled = fillPlan(run.plan, { ...frame, stops: clues.map((clue, i) => ({ ...clue, ...challenges[i] })) });
  if (!filled.ok) return { ok: false, error: `The pieces don't fit together:\n${filled.errors.join("\n")}` };
  const draft = normalizeHunt(qualityInput(filled.file));
  if (!draft.ok) return { ok: false, error: draft.errors.join("\n") };
  const quality = checkHunt(draft.draft);
  const broken = quality.findings.filter((f) => f.severity === "gate");
  if (broken.length > 0) {
    const lines = broken.map((f) => `${f.stopIndex === null ? "Hunt" : `Stop ${f.stopIndex + 1}`}: ${f.fix}`);
    return { ok: false, error: `The finished hunt breaks a must-pass rule. Correct the piece with --person.\n${lines.join("\n")}` };
  }
  return { ok: true, file: filled.file, report: buildReport(run, submissions, survey, quality, filled.file) };
}
