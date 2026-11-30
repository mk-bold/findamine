/**
 * Setup choices a creator must make on the new-hunt page. None is pre-selected:
 * in the privacy-fatigue study the builder decides each one, so the app does
 * not lower process burden by deciding for them. Each starts null (nothing
 * chosen) and must be set before the hunt can be created.
 *
 * Server-side defaults are unchanged: an API caller that omits a field, a seed,
 * or an existing hunt keeps the old defaults. This only governs the form.
 *
 * Pure, with no I/O.
 */

/** Inline message under a required choice that is still unset. */
export const CHOOSE_ONE = "Choose one";

/** The required choices on the manual form. */
export const MANUAL_REQUIRED_CHOICES = [
  "target_audience",
  "play_mode",
  "identity_mode",
  "clue_delivery",
  "navigation_help",
] as const;
export type NewHuntChoice = (typeof MANUAL_REQUIRED_CHOICES)[number];

/** The required choices on the AI form (its audience, play mode and identity are set by the builder itself). */
export const AI_REQUIRED_CHOICES = ["clue_delivery", "navigation_help"] as const satisfies readonly NewHuntChoice[];

export type NewHuntChoices = Partial<Record<NewHuntChoice, string | null | undefined>>;

/** Which of `required` are still unset (null, undefined or empty), in form order. */
export function missingChoices(
  choices: NewHuntChoices,
  required: readonly NewHuntChoice[] = MANUAL_REQUIRED_CHOICES
): NewHuntChoice[] {
  return required.filter((key) => {
    const value = choices[key];
    return typeof value !== "string" || value.length === 0;
  });
}
