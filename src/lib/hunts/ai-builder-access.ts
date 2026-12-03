/**
 * Who may use the AI building tools: "Build with AI" on the new-hunt page
 * (POST /api/v1/ai/recommend-hunt) and the stop editor's "Generate clue with AI"
 * and "Generate with AI" (POST /api/v1/ai/generate-clue, /api/v1/ai/generate-module),
 * plus the builder-side content and pairing endpoints (POST /api/v1/ai/content,
 * /api/v1/ai/suggest-pairings). Player-side AI (hints, answer feedback) is not gated.
 *
 * Platform admins and researchers only. Hunt creators, teachers and players do
 * not get it: in the two-week study participants build hunts by hand, so an AI
 * shortcut would lower process burden and confound the privacy-fatigue
 * manipulation. The API enforces this (403); hiding the button is a convenience.
 *
 * This is the ONLY place the rule lives. To open it up again, change
 * AI_HUNT_BUILDER_ROLES (or this function) and both the page and the route follow.
 *
 * Pure, with no I/O, so the browser and the server share one rule.
 */

/** The only roles that may use the AI hunt builder. */
const AI_HUNT_BUILDER_ROLES: readonly string[] = ["admin", "researcher"];

export interface AiHuntBuilderViewer {
  role: string;
}

/** May this account use the AI hunt builder? */
export function canUseAiHuntBuilder(viewer: AiHuntBuilderViewer | null | undefined): boolean {
  return !!viewer && typeof viewer.role === "string" && AI_HUNT_BUILDER_ROLES.includes(viewer.role);
}
