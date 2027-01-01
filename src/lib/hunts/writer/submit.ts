import { readAnswer } from "./answers";
import { checkAnswer } from "./checks";
import { MAX_TRIES } from "./limits";
import { instructionsFor, type PromptTexts } from "./prompts";
import { outcomeOf, surveyRun } from "./survey";
import type { PieceKind, Run, Submission, SurveyedPiece } from "./types";

/** Takes one answer, checks it, and says what to store. */

/** Pieces a person can write. The others are readers' opinions. */
const FOR_PEOPLE: ReadonlySet<PieceKind> = new Set(["premises", "pick", "voice", "beats", "frame", "clue", "challenge"]);

export type SubmitResult = { ok: true; submission: Submission } | { ok: false; error: string };

export interface SubmitRequest {
  piece: string;
  raw: string;
  by: Submission["by"];
}

const refuse = (error: string): SubmitResult => ({ ok: false, error });

function findPiece(pieces: readonly SurveyedPiece[], { piece: id, by }: SubmitRequest): SurveyedPiece | string {
  const found = pieces.find((p) => p.piece.id === id);
  const open = pieces.filter((p) => p.outcome.state === "open").map((p) => p.piece.id);
  if (!found) return `There is no piece "${id}" to answer now. Open: ${open.join(", ") || "none"}.`;
  if (by === "person") return FOR_PEOPLE.has(found.piece.kind) ? found : `"${id}" is a reader's opinion; a person can't hand it in.`;
  if (found.outcome.state === "done") return `"${id}" is already done.`;
  if (found.outcome.state === "stuck") return `"${id}" has had its ${MAX_TRIES} tries. A person has to write it: submit it with --person.`;
  return found;
}

export function submitAnswer(run: Run, submissions: readonly Submission[], request: SubmitRequest, prompts: PromptTexts): SubmitResult {
  const found = findPiece(surveyRun(run, submissions).pieces, request);
  if (typeof found === "string") return refuse(found);
  const { piece, story } = found;
  const number = submissions.filter((s) => s.piece === piece.id).length + 1;
  const base = { piece: piece.id, number, by: request.by };
  const read = readAnswer(piece, run.plan, request.raw);
  if (!read.ok) {
    const notes = read.errors.map((text) => ({ level: "must" as const, rule: "format", text }));
    return { ok: true, submission: { ...base, answer: request.raw.trim(), usable: false, accepted: false, notes } };
  }
  const notes = checkAnswer({ piece, answer: read.answer, plan: run.plan, story, placeNames: run.placeNames, instructions: instructionsFor(piece, prompts) });
  // A person may keep a line the habit list dislikes, but not an invented fact.
  const blocking = request.by === "person" ? notes.filter((n) => n.level === "must") : notes;
  return { ok: true, submission: { ...base, answer: read.answer, usable: true, accepted: blocking.length === 0, notes } };
}

export function triesLeft(submissions: readonly Submission[], pieceId: string): number {
  return Math.max(0, MAX_TRIES - outcomeOf(submissions, pieceId).tries);
}
