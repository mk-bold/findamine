/**
 * Single source for the facts the Privacy Policy and Terms of Use depend on.
 *
 * CONTACT_EMAIL must be a mailbox someone actually reads: Apple reviewers and
 * parents (COPPA requests) use it. Change it here and both pages follow.
 * Bump LAST_UPDATED whenever either policy's wording changes.
 */

export const OPERATOR_NAME = "Findamine";
/** The person legally responsible for the app (the data controller). */
export const OPERATOR_LEGAL_NAME = "Mark Keith";
export const SITE_DOMAIN = "findamine.app";
export const CONTACT_EMAIL = "mark.keith@gmail.com";
/** The US state whose law governs the Terms of Use. */
export const GOVERNING_STATE = "Utah";
/** ISO date (YYYY-MM-DD) the policies were last changed. */
export const LAST_UPDATED = "2026-11-14";

export const PRIVACY_PATH = "/privacy";
export const TERMS_PATH = "/terms";

/**
 * Version labels stored with every agreement (public.legal_acceptances,
 * migration 093). Bump the matching one in the same change as the wording.
 * Dates rather than numbers, so a stored version names the text it covers.
 */
export const TERMS_VERSION = LAST_UPDATED;
export const PRIVACY_VERSION = LAST_UPDATED;
/** The one-time agreement shown the first time someone creates a hunt. */
export const CREATOR_AGREEMENT_VERSION = "2026-12-01";
/** The supervision agreement a parent or teacher gives for a child account (D16). */
export const CHILD_SUPERVISION_VERSION = "2026-12-01";

/**
 * Re-acceptance (decision D3). When set, a signed-in user whose latest terms
 * acceptance is older than this version sees a blocking sheet with a checkbox
 * on their next visit. Null keeps the sheet off: it ships with the new terms,
 * after the attorney review (D20), and not before.
 */
export const TERMS_REACCEPT_REQUIRED_VERSION: string | null = null;
/** The short "what changed" list on the re-acceptance sheet. */
export const TERMS_CHANGE_SUMMARY: readonly string[] = [];

/**
 * The terms section the per-hunt briefing and the publish checklist link to.
 * "#safety" (Play safely and lawfully) until the new terms add "#risk" (Your
 * safety and the risks you accept); change both in the legal-text PR.
 */
export const TERMS_SAFETY_ANCHOR = "#safety";
export const TERMS_SAFETY_SECTION_TITLE = "Play safely and lawfully";
export const TERMS_CREATOR_ANCHOR = "#content";
export const TERMS_CREATOR_SECTION_TITLE = "Your content";

/** Public pages added with the safety work. */
export const SAFETY_PATH = "/safety";
export const CREATOR_GUIDELINES_PATH = "/creators/guidelines";
export const REMOVAL_REQUEST_PATH = "/removal-request";

/** "October 15, 2026" — formatted in UTC so the date never shifts by timezone. */
export function formatLegalDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}
