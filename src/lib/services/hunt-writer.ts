import { FINDBOT_SAFETY_RULES, aiUnavailable, chat, parseModelJson } from "@/lib/services/findbot";
import { applyWriting, type HuntWriting } from "@/lib/hunts/workspace/ai-writing";
import { fixable, readWriting, repairPrompt, writingPrompt, type WritingRequest } from "@/lib/hunts/workspace/ai-writing-prompt";
import { draftReport } from "@/lib/hunts/workspace/checks";
import { UNTITLED } from "@/lib/hunts/workspace/defaults";
import type { SavedHunt } from "@/lib/hunts/workspace/types";

/**
 * Writes a whole hunt with a strong model, checks it with the same rules the
 * builder shows, and sends it back once if it broke any. See "Writing whole
 * hunts" in docs/AI_MODEL_CHOICE.md for why this doesn't use FindBot's model.
 */

export const DEFAULT_HUNT_WRITER_MODEL = "anthropic/claude-opus-5.5";
export const DEFAULT_HUNT_WRITER_FALLBACK = "anthropic/claude-sonnet-5.6";
/** Per attempt. There are at most two, and the route's maxDuration has to be longer than both. */
export const HUNT_WRITER_TIMEOUT_MS = 140_000;
const MAX_TOKENS = 16_000;

const SYSTEM = "You write GPS scavenger hunts that feel like a person made them. Output valid JSON only.";

function models(): string[] {
  const first = process.env.HUNT_WRITER_MODEL?.trim() || DEFAULT_HUNT_WRITER_MODEL;
  return [...new Set([first, DEFAULT_HUNT_WRITER_FALLBACK])];
}

async function attempt(prompt: string, ids: readonly string[]) {
  const text = await chat({
    system: SYSTEM,
    user: prompt,
    maxTokens: MAX_TOKENS,
    json: true,
    job: { models: models(), effort: "medium", timeoutMs: HUNT_WRITER_TIMEOUT_MS, maxRetries: 0 },
  });
  let reply: unknown = null;
  try {
    reply = parseModelJson(text);
  } catch {
    return { text, read: { ok: false as const, errors: ["The reply was not one JSON object."] } };
  }
  return { text, read: readWriting(reply, ids) };
}

export async function writeHunt(request: WritingRequest, saved: Pick<SavedHunt, "stops" | "metadata">): Promise<HuntWriting> {
  const ids = request.draft.stops.map((s) => s.id);
  const prompt = `${writingPrompt(request)}\n\n${FINDBOT_SAFETY_RULES}`;
  const problemsIn = (writing: HuntWriting): string[] => {
    const draft = applyWriting(request.draft, writing, request.keep, UNTITLED);
    return fixable(draftReport(draft, saved).checks, draft);
  };

  const first = await attempt(prompt, ids).catch(() => null);
  if (!first) throw aiUnavailable("write this hunt");
  const problems = first.read.ok ? problemsIn(first.read.writing) : first.read.errors;
  if (first.read.ok && problems.length === 0) return first.read.writing;

  const second = await attempt(repairPrompt(prompt, first.text.slice(0, 40_000), problems), ids).catch(() => null);
  const best = second?.read.ok && (!first.read.ok || problemsIn(second.read.writing).length < problems.length) ? second.read : first.read;
  // A few things left to fix are fine: the builder lists them. A reply that can't be read is not.
  if (!best.ok) throw aiUnavailable("write this hunt");
  return best.writing;
}
