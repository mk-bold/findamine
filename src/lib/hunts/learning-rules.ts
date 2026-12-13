/**
 * Organizer-configured learning rules per hunt (stored in `hunts.metadata.learning_rules`).
 *
 * Off by default (`FINDAMINE_LEARNING_RULES_ENABLED=1`).
 * Keeps research allocation separate from organizer game settings, and fails
 * closed on invalid inputs or unauthorized edits.
 */

export const LEARNING_RULES_KEY = "learning_rules";

export const REFLECTION_MODES = ["none", "optional", "required"] as const;
export const AI_ASSISTANCE_MODES = ["off", "clarifying_only", "suggestions"] as const;

export type ReflectionMode = (typeof REFLECTION_MODES)[number];
export type AiAssistanceMode = (typeof AI_ASSISTANCE_MODES)[number];

export interface HuntLearningRules {
  reflection_mode: ReflectionMode;
  ai_assistance: AiAssistanceMode;
  require_own_words_first: boolean;
}

export const DEFAULT_LEARNING_RULES: HuntLearningRules = {
  reflection_mode: "optional",
  ai_assistance: "clarifying_only",
  require_own_words_first: true,
};

export function learningRulesEnabled(): boolean {
  return process.env.FINDAMINE_LEARNING_RULES_ENABLED === "1";
}

export function readLearningRules(
  huntMetadata: Readonly<Record<string, unknown>> | null | undefined
): HuntLearningRules {
  const raw = huntMetadata?.[LEARNING_RULES_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_LEARNING_RULES };
  }
  const obj = raw as Record<string, unknown>;
  const reflection_mode = (REFLECTION_MODES as readonly string[]).includes(String(obj.reflection_mode))
    ? (obj.reflection_mode as ReflectionMode)
    : DEFAULT_LEARNING_RULES.reflection_mode;
  const ai_assistance = (AI_ASSISTANCE_MODES as readonly string[]).includes(String(obj.ai_assistance))
    ? (obj.ai_assistance as AiAssistanceMode)
    : DEFAULT_LEARNING_RULES.ai_assistance;
  const require_own_words_first =
    typeof obj.require_own_words_first === "boolean"
      ? obj.require_own_words_first
      : DEFAULT_LEARNING_RULES.require_own_words_first;

  return { reflection_mode, ai_assistance, require_own_words_first };
}

/**
 * Strict parser for organizer updates. Rejects invalid values rather than
 * silently changing the requested rules.
 */
export function parseLearningRules(
  raw: unknown
): { ok: true; rules: HuntLearningRules } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Learning rules must be an object." };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.reflection_mode !== "string" || !(REFLECTION_MODES as readonly string[]).includes(obj.reflection_mode)) {
    return { ok: false, error: "reflection_mode must be one of: none, optional, required." };
  }
  if (typeof obj.ai_assistance !== "string" || !(AI_ASSISTANCE_MODES as readonly string[]).includes(obj.ai_assistance)) {
    return { ok: false, error: "ai_assistance must be one of: off, clarifying_only, suggestions." };
  }
  if (typeof obj.require_own_words_first !== "boolean") {
    return { ok: false, error: "require_own_words_first must be a boolean." };
  }
  return {
    ok: true,
    rules: {
      reflection_mode: obj.reflection_mode as ReflectionMode,
      ai_assistance: obj.ai_assistance as AiAssistanceMode,
      require_own_words_first: obj.require_own_words_first,
    },
  };
}

/**
 * Server-side enforcement for AI reflection actions so client-side bypass
 * attempts cannot override the organizer's rules.
 */
export function assertLearningRuleActionAllowed(
  rules: HuntLearningRules,
  request: { kind: "clarifying_question" | "suggestion"; hasPlayerDraft: boolean }
): { allowed: true } | { allowed: false; status: 400 | 403; reason: string } {
  if (rules.ai_assistance === "off") {
    return { allowed: false, status: 403, reason: "AI reflection assistance is turned off for this hunt." };
  }
  if (request.kind === "suggestion" && rules.ai_assistance === "clarifying_only") {
    return {
      allowed: false,
      status: 403,
      reason: "This hunt only allows clarifying questions, not AI writing suggestions.",
    };
  }
  if (rules.require_own_words_first && !request.hasPlayerDraft) {
    return {
      allowed: false,
      status: 400,
      reason: "Write your own observation first before asking for AI reflection help.",
    };
  }
  return { allowed: true };
}
