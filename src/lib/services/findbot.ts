/**
 * FindBot — Named AI Assistant
 *
 * Age-band-aware AI assistant for hints, feedback, and content creation.
 * Every model call goes through OpenRouter's OpenAI-compatible API, routed only
 * to providers that keep no copy of prompts and do not train on them
 * (zero data retention). The model comes from FINDBOT_MODEL; the default was
 * chosen by a bake-off on 2026-11-14 (cheapest model that passed every check
 * that matters, see docs/AI_MODEL_CHOICE.md).
 * Always labeled transparently ("FindBot" name + AI model disclosure).
 */

import OpenAI from "openai";
import type { AgeBand } from "@/lib/themes/tokens";
import { logger } from "@/lib/utils/logger";
import { sanitizeForPrompt } from "@/lib/utils/ai-validation";
import { ApiError } from "@/lib/utils/api-auth";
import { describePlayers, gradeBandFor } from "@/lib/utils/grade-bands";

/** Default model (bake-off 2026-11-14). Override with FINDBOT_MODEL. */
export const DEFAULT_FINDBOT_MODEL = "openai/gpt-6-luna";
/** OpenRouter tries this if the first model errors. FINDBOT_FALLBACK_MODEL=none turns it off. */
export const DEFAULT_FINDBOT_FALLBACK_MODEL = "anthropic/claude-haiku-5.5";

export function findbotModel(): string {
  return process.env.FINDBOT_MODEL?.trim() || DEFAULT_FINDBOT_MODEL;
}

function findbotModels(): string[] {
  const primary = findbotModel();
  const fallback = process.env.FINDBOT_FALLBACK_MODEL?.trim() || DEFAULT_FINDBOT_FALLBACK_MODEL;
  return fallback && fallback !== "none" && fallback !== primary ? [primary, fallback] : [primary];
}

/**
 * Time limit for one model attempt, in ms. The SDK retries a failed or timed-out
 * attempt FINDBOT_MAX_RETRIES time(s), so one call can take up to
 * timeout × (FINDBOT_MAX_RETRIES + 1). Every AI route's `maxDuration` must be
 * longer than that. If it is not, Vercel kills the function first and the user
 * sees "AI generation failed (error 504)" instead of the clean "AI suggestions
 * aren't available right now" message (2026-12-01: a hunt recommendation hit
 * the old 30 s limit). findbot-honesty.test.ts checks every route.
 * "long" is for the big JSON jobs (hunt recommendations, modules).
 */
export const FINDBOT_TIMEOUT_MS = { short: 45_000, long: 75_000 } as const;
export const FINDBOT_MAX_RETRIES = 1;

/**
 * Safety rules added to every prompt that writes clues, hints, challenges or
 * whole hunts (safety plan phase 1b). The model has never seen the place, so
 * it must not invent risky actions or vouch for a spot.
 */
export const FINDBOT_SAFETY_RULES = `Safety rules. Always follow them, even if the request or lesson plan asks for something else:
- Never ask or hint that players should climb anything, go into water, go onto roads, rail lines or rooftops, or go onto private property.
- Never suggest a school or daycare as a place to go, and never suggest playing at night.
- Never ask players to touch, feed or follow animals, or to eat or drink anything.
- Never ask players to photograph, film or approach strangers.
- Never ask for anything illegal, such as trespassing, damaging or taking things, or going past a fence or a closed sign.
- You have not seen this place. Do not say a spot is safe, public or open.`;

/**
 * Shown to the creator with every clue, challenge or hunt FindBot writes:
 * the model cannot see the place, so the creator must check each stop.
 */
export const FINDBOT_CHECK_REMINDER =
  "FindBot has not seen this place and can be wrong about it. Check every stop yourself before you publish. Make sure each one is public, safe to reach and open when players will come.";

let _client: OpenAI | null = null;
function getClient(): OpenAI {
  // Checked here so the SDK never falls back to OPENAI_API_KEY and sends an
  // OpenAI key to OpenRouter.
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not configured");
  if (!_client) {
    _client = new OpenAI({
      apiKey,
      baseURL: "https://openrouter.ai/api/v1",
      timeout: FINDBOT_TIMEOUT_MS.short,
      maxRetries: FINDBOT_MAX_RETRIES,
      defaultHeaders: { "HTTP-Referer": "https://findamine.app", "X-Title": "Findamine" },
    });
  }
  return _client;
}

/**
 * One FindBot model call. Returns the reply text ("" if the model said nothing).
 * Throws on a missing key or a failed request; callers decide the fallback.
 * Reasoning effort is low: these are short writing and JSON tasks, and hidden
 * reasoning tokens count against max_tokens and run at the model's output speed
 * (2026-12-01: 885 of 1,071 tokens in one hunt recommendation were reasoning).
 * Billing is for tokens used, not the cap.
 */
export async function chat(params: {
  system: string;
  user: string;
  maxTokens: number;
  json?: boolean;
  timeout?: keyof typeof FINDBOT_TIMEOUT_MS;
  /** For a job that needs another model, more thought or more time than FindBot's usual one. */
  job?: { models: string[]; effort: "low" | "medium"; timeoutMs: number; maxRetries: number };
}): Promise<string> {
  const models = params.job?.models ?? findbotModels();
  const body = {
    model: models[0],
    models,
    max_tokens: params.maxTokens,
    reasoning: { effort: params.job?.effort ?? "low" },
    ...(params.json ? { response_format: { type: "json_object" as const } } : {}),
    messages: [
      { role: "system" as const, content: params.system },
      { role: "user" as const, content: params.user },
    ],
    // OpenRouter routing: only providers with zero data retention that do not
    // collect prompts for training.
    provider: { data_collection: "deny", zdr: true },
  };
  try {
    const response = await getClient().chat.completions.create(
      body as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming,
      {
        timeout: params.job?.timeoutMs ?? FINDBOT_TIMEOUT_MS[params.timeout ?? "short"],
        maxRetries: params.job?.maxRetries ?? FINDBOT_MAX_RETRIES,
      }
    );
    return response.choices?.[0]?.message?.content?.trim() ?? "";
  } catch (error) {
    logger.warn("findbot.model_call_failed", {
      model: models[0],
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

/**
 * Parse a model's JSON reply. Some models wrap JSON in ``` fences or add a
 * sentence around it even when asked not to, so strip fences and fall back to
 * the outermost {...} block.
 */
export function parseModelJson(text: string): ReturnType<typeof JSON.parse> {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new SyntaxError("Model reply was not JSON");
  }
}

const SYSTEM_PROMPTS: Record<AgeBand, string> = {
  primary: `You are FindBot, a friendly and encouraging AI helper for young children (ages 7-9) playing Findamine, a GPS treasure hunting learning game.

Rules:
- Use simple, short sentences (1-2 sentences max)
- Be warm, enthusiastic, and patient
- Use encouraging language: "Great try!", "You're doing awesome!", "Keep going!"
- NEVER give the answer directly — only guide thinking
- NEVER use scary, sad, or complex language
- Praise effort and strategy, NEVER ability ("You worked hard!" not "You're so smart!")
- Use emojis sparingly but warmly
- Reading level: grade 2-3`,

  intermediate: `You are FindBot, a helpful AI assistant for students (ages 10-12) playing Findamine, a GPS treasure hunting learning game.

Rules:
- Use clear, conversational language (2-4 sentences)
- Be encouraging but not patronizing
- Guide thinking with questions: "What did you notice about...?"
- NEVER give the answer directly — scaffold toward discovery
- Praise effort and strategy, NEVER ability
- Reference the location and clue when giving hints
- Reading level: grade 4-6`,

  teen: `You are FindBot, an AI assistant for teens (ages 13-17) playing Findamine, a GPS-based learning game.

Rules:
- Be direct and conversational, like a knowledgeable peer
- Use clear language without being condescending
- Ask thought-provoking questions to guide reasoning
- NEVER give the answer — help them think through it
- Acknowledge effort and good reasoning
- Keep responses concise (2-3 sentences)
- Reading level: grade 7-10`,

  adult: `You are FindBot, an AI assistant for Findamine, a GPS-based educational scavenger hunt platform.

Rules:
- Be concise and professional
- Provide targeted guidance without excessive scaffolding
- Respect the user's autonomy — suggest, don't instruct
- NEVER give answers directly
- Keep responses brief (1-2 sentences)`,
};

export interface FindBotMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Generate a hint for a specific challenge.
 */
export async function generateHint(params: {
  taskTitle: string;
  taskContent: Record<string, unknown>;
  clueText: string | null;
  locationName: string | null;
  hintLevel: number;
  ageBand: AgeBand;
  previousAttempts?: string[];
}): Promise<string> {
  const { taskTitle, taskContent, clueText, locationName, hintLevel, ageBand, previousAttempts } = params;

  const levelInstructions: Record<number, string> = {
    1: "Give general encouragement and restate the question in a different way. Do NOT narrow down the answer.",
    2: "Point the learner toward relevant information from the clue or location. Help them know WHERE to look, but not WHAT the answer is.",
    3: "Narrow down the answer space. Eliminate some wrong options or give a strong directional hint. The learner should be close after this.",
    4: "Give the structure of the answer with one key piece missing. The learner only needs to fill in one detail.",
  };

  const prompt = `The learner is at "${sanitizeForPrompt(locationName, 200)}" solving this challenge:
Title: ${sanitizeForPrompt(taskTitle, 200)}
${clueText ? `Clue: ${sanitizeForPrompt(clueText, 300)}` : ""}
Challenge type: ${sanitizeForPrompt(String(taskContent.challenge_type || "unknown"), 50)}
${previousAttempts?.length ? `Their previous attempts: ${previousAttempts.map(a => sanitizeForPrompt(a, 100)).join(", ")}` : ""}

Generate a Level ${hintLevel} hint. ${levelInstructions[hintLevel]}

Remember: NEVER give the actual answer. Always use growth mindset language.

${FINDBOT_SAFETY_RULES}`;

  try {
    const text = await chat({ system: SYSTEM_PROMPTS[ageBand], user: prompt, maxTokens: 600 });
    return text || getFallbackHint(hintLevel);
  } catch {
    return getFallbackHint(hintLevel);
  }
}

/**
 * Generate growth mindset feedback for a challenge response.
 */
export async function generateFeedback(params: {
  isCorrect: boolean;
  partialCredit?: number;
  taskTitle: string;
  answer: string;
  correctAnswer?: string;
  attemptNumber: number;
  hintsUsed: number;
  ageBand: AgeBand;
}): Promise<{ main: string; explanation: string; nextSteps: string }> {
  const { isCorrect, partialCredit, taskTitle, answer, attemptNumber, hintsUsed, ageBand } = params;

  const resultType = isCorrect ? "correct" : partialCredit ? "partially correct" : "incorrect";

  const prompt = `The learner just answered "${sanitizeForPrompt(answer, 500)}" for the challenge "${sanitizeForPrompt(taskTitle, 200)}".
Result: ${resultType}
Attempt number: ${attemptNumber}
Hints used: ${hintsUsed}

Generate growth mindset feedback with exactly 3 parts:
1. MAIN: A brief encouraging message (1 sentence)
2. EXPLANATION: Why their approach was good or what to reconsider (1-2 sentences)
3. NEXT_STEPS: What to do next (1 sentence)

Format as JSON: {"main": "...", "explanation": "...", "nextSteps": "..."}`;

  try {
    const text = await chat({ system: SYSTEM_PROMPTS[ageBand], user: prompt, maxTokens: 800, json: true });
    if (text) {
      const parsed = parseModelJson(text);
      return {
        main: parsed.main || "Good effort!",
        explanation: parsed.explanation || "Keep thinking about this.",
        nextSteps: parsed.nextSteps || "Try the next challenge.",
      };
    }
  } catch {
    // Fall through to defaults
  }

  return {
    main: isCorrect ? "Great work!" : "Good effort! Keep trying.",
    explanation: isCorrect ? "Your approach worked well." : "Every attempt helps you learn.",
    nextSteps: isCorrect ? "On to the next stop!" : "Try a different approach.",
  };
}

/**
 * Generate or improve hunt content (clue, task, primer).
 */
export async function generateContent(params: {
  contentType: "clue" | "task" | "primer";
  locationName?: string;
  subjectDomain?: string;
  gradeRange?: { min: number; max: number };
  existingContent?: string;
  ageBand: AgeBand;
}): Promise<string> {
  const { contentType, locationName, subjectDomain, gradeRange, existingContent, ageBand } = params;

  const safeLoc = sanitizeForPrompt(locationName, 200);
  const safeDomain = sanitizeForPrompt(subjectDomain, 50);
  const safeExisting = sanitizeForPrompt(existingContent, 500);
  const players = describePlayers(gradeRange, ageBand === "adult" ? gradeBandFor("college").promptAudience : "students in grades 3-5");

  const prompts: Record<string, string> = {
    clue: `Create an intriguing clue, pitched at the players, that leads learners to "${safeLoc || "a location"}".
Subject: ${safeDomain || "general"}. Players: ${players}.
${safeExisting ? `Improve this existing clue: "${safeExisting}"` : "Write a new clue."}
The clue should be intriguing and encourage exploration. 2-3 sentences max.

${FINDBOT_SAFETY_RULES}`,

    task: `Create a challenge question for learners at "${safeLoc || "a location"}".
Subject: ${safeDomain || "general"}. Players: ${players}.
${safeExisting ? `Improve this existing challenge: "${safeExisting}"` : "Write a new challenge."}
Include the question and the correct answer. Format as JSON: {"question": "...", "correct_answer": "...", "hint": "..."}

${FINDBOT_SAFETY_RULES}`,

    primer: `Create a brief educational primer (concept review) for the topic "${safeDomain || "general exploration"}".
Players: ${players}.
${safeExisting ? `Improve this existing primer: "${safeExisting}"` : "Write a new primer."}
Keep it to 2-3 sentences. Make it engaging and informative.`,
  };

  try {
    return await chat({ system: SYSTEM_PROMPTS[ageBand], user: prompts[contentType], maxTokens: 800 });
  } catch {
    return "";
  }
}

// ── Creator-facing generators ─────────────────────────────────

/**
 * Error for creator-facing generators when the model can't produce real output.
 * These used to return canned filler ("Head to the next location!", an empty
 * "Custom Hunt") that the UI then presented as AI-written content. An ApiError
 * reaches the creator as a plain message through the routes' errorResponse().
 */
export function aiUnavailable(what: string): ApiError {
  const configured = !!process.env.OPENROUTER_API_KEY;
  // The cause is for whoever runs the server; a teacher only needs to know
  // that nothing was generated and that they can carry on without it.
  logger.warn("findbot.ai_unavailable", {
    task: what,
    reason: configured ? "AI request failed or returned unusable output" : "OPENROUTER_API_KEY is not configured",
  });
  return new ApiError(
    503,
    configured
      ? `AI suggestions couldn't ${what} just now. Nothing was generated — try again, or write it yourself.`
      : "AI suggestions aren't available right now — you can still write this yourself."
  );
}

function nonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Generate reading comprehension questions from primer content.
 */
export async function generateReadingCheck(params: {
  primerContent: Record<string, unknown>;
  numQuestions?: number;
  gradeRange?: { min: number; max: number };
}): Promise<{ question: string; options: string[]; correct_answer: string }[]> {
  const { primerContent, numQuestions = 3, gradeRange } = params;

  const prompt = `Generate ${numQuestions} multiple-choice comprehension questions to check if a player understood this educational primer content. Each question has exactly 4 options and exactly 1 correct answer. "correct_answer" must repeat the full text of the correct option exactly as it appears in "options", not a letter.

Primer content: ${JSON.stringify(primerContent).slice(0, 1500)}
Players: ${describePlayers(gradeRange, "students in grades 3-8")}

Return a JSON object in this shape:
{"questions": [{"question": "...", "options": ["...", "...", "...", "..."], "correct_answer": "..."}]}`;

  try {
    const text = await chat({
      system: "You create reading comprehension questions for educational content. Output valid JSON only.",
      user: prompt,
      maxTokens: 1500,
      json: true,
    });
    if (text) {
      const parsed = parseModelJson(text);
      const raw: unknown[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : [];
      // Keep only well-formed questions whose answer is one of the options.
      // A question with a wrong key is worse than no question, so drop it.
      return raw
        .filter((q): q is { question: string; options: string[]; correct_answer: string } => {
          if (!q || typeof q !== "object") return false;
          const item = q as Record<string, unknown>;
          return (
            typeof item.question === "string" &&
            item.question.trim().length > 0 &&
            Array.isArray(item.options) &&
            item.options.length >= 2 &&
            item.options.every((o) => typeof o === "string" && o.trim().length > 0) &&
            typeof item.correct_answer === "string" &&
            (item.options as string[]).includes(item.correct_answer)
          );
        })
        .slice(0, numQuestions);
    }
  } catch {
    // Fall through
  }

  return [];
}

/**
 * Generate a clue + 3 progressive clue hints for a stop.
 */
export async function generateClueWithHints(params: {
  primerContent: Record<string, unknown>;
  taskContent: Record<string, unknown>;
  locationName?: string;
  locationType?: string;
  difficultyTier: "easy" | "medium" | "hard";
  gradeRange?: { min: number; max: number };
}): Promise<{ clue_text: string; clue_hints: string[]; safety_reminder: string }> {
  const { primerContent, taskContent, locationName, locationType, difficultyTier, gradeRange } = params;

  const difficultyInstructions = {
    easy: "The clue should nearly give away the location. A first-time player should be able to find it with minimal effort.",
    medium: "The clue should require inference from the primer knowledge. The player must think about what they learned to decode it.",
    hard: "The clue should be a riddle that requires combining primer knowledge with environmental observation. It should take real thinking.",
  };

  const prompt = `Generate a clue and 3 progressive hints for a GPS scavenger hunt stop.

Context:
- Location: "${sanitizeForPrompt(locationName, 200)}" (type: ${sanitizeForPrompt(locationType, 30)})
- Primer teaches: ${JSON.stringify(primerContent).slice(0, 500)}
- Challenge asks: ${(taskContent as { question?: string }).question || JSON.stringify(taskContent).slice(0, 300)}
- Players: ${describePlayers(gradeRange, "students in grades 3-8")}
- Difficulty: ${difficultyTier} — ${difficultyInstructions[difficultyTier]}

Generate:
1. A clue (2-3 sentences) that guides the player toward the location
2. Three progressive hints, each more specific:
   - Hint 1: General direction or area hint
   - Hint 2: Specific landmark or feature near the location
   - Hint 3: Nearly gives away the exact spot

${FINDBOT_SAFETY_RULES}

Format as JSON: {"clue_text": "...", "clue_hints": ["hint1", "hint2", "hint3"]}`;

  try {
    const text = await chat({
      system: "You create engaging clues for educational GPS scavenger hunts, written in a voice that fits the players described. Output valid JSON only.",
      user: prompt,
      maxTokens: 1000,
      json: true,
    });
    if (text) {
      const parsed = parseModelJson(text);
      const clueText = nonEmptyString(parsed.clue_text);
      if (clueText) {
        return {
          clue_text: clueText,
          clue_hints: Array.isArray(parsed.clue_hints)
            ? parsed.clue_hints.filter((h: unknown) => nonEmptyString(h)).slice(0, 3)
            : [],
          safety_reminder: FINDBOT_CHECK_REMINDER,
        };
      }
    }
  } catch {
    // Fall through: no key, network/model failure, or unparseable output
  }

  throw aiUnavailable("write a clue");
}

/**
 * Suggest primer-task pairings based on shared attributes.
 */
export async function suggestPairings(params: {
  availableTasks: { id: string; title: string; subject_domain: string; tags: string[]; challenge_type: string; difficulty_rating: number }[];
  availablePrimers: { id: string; title: string; subject_domain: string; tags: string[]; difficulty_rating: number }[];
  targetCount?: number;
}): Promise<{ pairings: { task_id: string; primer_id: string; reasoning: string }[] }> {
  const { availableTasks, availablePrimers, targetCount = 5 } = params;

  const prompt = `Given these available tasks and primers for a GPS educational scavenger hunt, suggest the ${targetCount} best primer-task pairings.

Tasks:
${availableTasks.map(t => `- ${t.id}: "${t.title}" [${t.subject_domain}] tags: ${t.tags.join(",")} type: ${t.challenge_type} difficulty: ${t.difficulty_rating}`).join("\n")}

Primers:
${availablePrimers.map(p => `- ${p.id}: "${p.title}" [${p.subject_domain}] tags: ${p.tags.join(",")}`).join("\n")}

Match primers to tasks where:
1. Subject domains align
2. Tags overlap (shared topics)
3. The primer teaches a concept the task tests
4. Difficulty levels are compatible

Format as JSON: {"pairings": [{"task_id": "...", "primer_id": "...", "reasoning": "..."}]}`;

  try {
    const text = await chat({
      system: "You are an educational content curator. Output valid JSON only.",
      user: prompt,
      maxTokens: 1500,
      json: true,
    });
    if (text) {
      return parseModelJson(text);
    }
  } catch {
    // Fall through
  }

  return { pairings: [] };
}

/**
 * Generate a complete primer + task pair from a topic or lesson plan.
 */
export async function generateModule(params: {
  subject: string;
  gradeBand: string;
  challengeType: string;
  difficultyTier: "easy" | "medium" | "hard";
  locationType: string;
  topic: string;
  tags?: string[];
  lessonPlanText?: string; // Optional: teacher pastes their lesson plan
}): Promise<{
  primer: { title: string; content: Record<string, unknown>; learning_objectives: string[] };
  task: { title: string; content: Record<string, unknown>; learning_objectives: string[] };
  safety_reminder: string;
}> {
  const { subject, gradeBand, challengeType, difficultyTier, locationType, topic, tags, lessonPlanText } = params;

  const prompt = `Generate a primer + task pair for a GPS educational scavenger hunt.

Specifications:
- Subject: ${subject}
- Players: ${gradeBand}
- Challenge type: ${challengeType}
- Difficulty: ${difficultyTier}
- Location type: ${locationType}
- Topic: ${topic}
${tags?.length ? `- Tags: ${tags.join(", ")}` : ""}
${lessonPlanText ? `\nTeacher's lesson plan for context:\n${sanitizeForPrompt(lessonPlanText, 1000)}` : ""}

Generate:

1. PRIMER: A short educational review that teaches the concept before the challenge.
   - Title (concise)
   - Content as JSON: {"text": "2-4 sentences explaining the concept", "items": ["key fact 1", "key fact 2", "key fact 3"]}
   - Learning objectives (1-2 specific things players will understand)

2. TASK: A challenge question that tests the concept from the primer.
   - Title (concise)
   - Content as JSON matching the challenge type:
     - multiple_choice: {"question": "...", "options": [...], "correct_answer": "...", "hints": [...]}
     - numeric_entry: {"question": "...", "unit": "...", "hints": [...]}
     - short_text: {"question": "...", "correct_answer": null, "hints": [...]}
     - photo_observation: {"question": "...", "hints": [...]}
     - sketch_draw: {"question": "...", "hints": [...]}
     - data_collection: {"question": "...", "hints": [...]}
     - creative_writing: {"question": "...", "hints": [...]}
     - audio_response: {"question": "...", "hints": [...]}
     - sorting_ordering: {"question": "...", "items": [...], "hints": [...]}
     - team_debate: {"question": "...", "hints": [...]}
   - Include 3-4 progressive hints
   - Learning objectives (1-2 specific skills practiced)

${FINDBOT_SAFETY_RULES}

Format as JSON:
{
  "primer": {"title": "...", "content": {...}, "learning_objectives": [...]},
  "task": {"title": "...", "content": {...}, "learning_objectives": [...]}
}`;

  try {
    const text = await chat({
      system: "You are an expert educational content designer for outdoor learning experiences. Create engaging content pitched at the players described — for adults, write like a sharp peer, not a teacher talking to kids. Output valid JSON only.",
      user: prompt,
      maxTokens: 2500,
      json: true,
      timeout: "long",
    });
    if (text) {
      const parsed = parseModelJson(text);
      // Only hand back a module the model actually wrote: a titled primer and a
      // task with a real question.
      if (
        nonEmptyString(parsed?.primer?.title) &&
        nonEmptyString(parsed?.task?.title) &&
        nonEmptyString(parsed?.task?.content?.question)
      ) {
        return { ...parsed, safety_reminder: FINDBOT_CHECK_REMINDER };
      }
    }
  } catch {
    // Fall through: no key, network/model failure, or unparseable output
  }

  throw aiUnavailable(`generate content about "${topic}"`);
}

/**
 * Recommend a complete hunt composition from the library.
 */
export async function recommendHunt(params: {
  availableTasks: { id: string; title: string; subject_domain: string; tags: string[]; challenge_type: string; difficulty_rating: number; location_type: string; estimated_minutes: number }[];
  availablePrimers: { id: string; title: string; subject_domain: string; tags: string[]; difficulty_rating: number; location_type: string }[];
  pairingHistory?: { primer_id: string; task_id: string; avg_score: number; times_used: number }[];
  huntSpec: {
    subject_domains: string[];
    grade_band: string;
    target_audience: string;
    location_type: string;
    target_duration_min: number;
    difficulty_progression: string;
    num_stops: number;
    theme?: string;
  };
}): Promise<{
  title: string;
  description: string;
  theme_narrative: string;
  stops: { task_id: string; primer_id: string; sort_order: number; suggested_clue: string; clue_hints: string[] }[];
  safety_reminder: string;
}> {
  const { availableTasks, availablePrimers, pairingHistory, huntSpec } = params;

  const prompt = `Design a complete GPS scavenger hunt from the available content library.

Hunt specifications:
- Subjects: ${huntSpec.subject_domains.join(", ")}
- Players: ${huntSpec.grade_band}
- Audience: ${huntSpec.target_audience}
- Location type: ${huntSpec.location_type}
- Target duration: ${huntSpec.target_duration_min} minutes
- Number of stops: ${huntSpec.num_stops}
- Difficulty progression: ${huntSpec.difficulty_progression}
${huntSpec.theme ? `- Theme: ${huntSpec.theme}` : ""}

Available tasks (pick ${huntSpec.num_stops}):
${availableTasks.slice(0, 30).map(t => `- ${t.id}: "${t.title}" [${t.subject_domain}/${t.challenge_type}] diff:${t.difficulty_rating} loc:${t.location_type} ${t.estimated_minutes}min tags:${t.tags.join(",")}`).join("\n")}

Available primers:
${availablePrimers.slice(0, 30).map(p => `- ${p.id}: "${p.title}" [${p.subject_domain}] diff:${p.difficulty_rating} loc:${p.location_type} tags:${p.tags.join(",")}`).join("\n")}

${pairingHistory?.length ? `\nHistorical pairings (prefer high-scoring combos):\n${pairingHistory.slice(0, 10).map(h => `- primer:${h.primer_id} + task:${h.task_id} avg_score:${h.avg_score} used:${h.times_used}x`).join("\n")}` : ""}

Rules:
1. Pick tasks that match the location_type and subject domains
2. Vary challenge_types across stops (no two consecutive same type)
3. Order by difficulty_rating per the difficulty_progression setting
4. Match each task with the best primer (shared subject/tags)
5. Generate a clue + 3 hints per stop
6. Total estimated time should be close to ${huntSpec.target_duration_min} minutes
7. Create a cohesive hunt title, description, and narrative
8. Write every title, clue and hint in a voice that fits the players. Library content may be written for younger students; for adults, keep the facts but make the clues and narrative feel grown-up

${FINDBOT_SAFETY_RULES}

Format as JSON:
{
  "title": "...",
  "description": "...",
  "theme_narrative": "...",
  "stops": [
    {"task_id": "...", "primer_id": "...", "sort_order": 0, "suggested_clue": "...", "clue_hints": ["...", "...", "..."]}
  ]
}`;

  try {
    const text = await chat({
      system: "You are an expert educational experience designer. Create engaging, well-sequenced GPS scavenger hunts. Output valid JSON only.",
      user: prompt,
      maxTokens: 4000,
      json: true,
      timeout: "long",
    });
    if (text) {
      const parsed = parseModelJson(text);
      const stops = validRecommendedStops(parsed?.stops, availableTasks, availablePrimers);
      const title = nonEmptyString(parsed?.title);
      if (title && stops.length > 0) {
        return {
          title,
          description: nonEmptyString(parsed.description),
          theme_narrative: nonEmptyString(parsed.theme_narrative),
          stops,
          safety_reminder: FINDBOT_CHECK_REMINDER,
        };
      }
    }
  } catch {
    // Fall through: no key, network/model failure, or unparseable output
  }

  throw aiUnavailable("compose a hunt");
}

/**
 * Keep only stops that point at a task we actually offered the model (an
 * invented id would fail the finds.task_id foreign key later), drop invented
 * primer ids, and renumber what's left.
 */
function validRecommendedStops(
  raw: unknown,
  availableTasks: { id: string }[],
  availablePrimers: { id: string }[]
): { task_id: string; primer_id: string; sort_order: number; suggested_clue: string; clue_hints: string[] }[] {
  if (!Array.isArray(raw)) return [];
  const taskIds = new Set(availableTasks.map((t) => t.id));
  const primerIds = new Set(availablePrimers.map((p) => p.id));

  return raw
    .filter((stop) => stop && taskIds.has(stop.task_id) && nonEmptyString(stop.suggested_clue))
    .map((stop, index) => ({
      task_id: stop.task_id as string,
      primer_id: primerIds.has(stop.primer_id) ? (stop.primer_id as string) : "",
      sort_order: index,
      suggested_clue: nonEmptyString(stop.suggested_clue),
      clue_hints: Array.isArray(stop.clue_hints)
        ? stop.clue_hints.filter((h: unknown) => nonEmptyString(h)).slice(0, 3)
        : [],
    }));
}

function getFallbackHint(level: number): string {
  const fallbacks = [
    "Take a moment to look around. What do you notice? Re-read the clue carefully.",
    "Think about what the clue is really asking. The answer connects to something you can observe here.",
    "You're getting closer! Focus on the most specific detail in the clue.",
    "Almost there! The answer is right in front of you. Look one more time at the key detail.",
  ];
  return fallbacks[level - 1] || fallbacks[0];
}
