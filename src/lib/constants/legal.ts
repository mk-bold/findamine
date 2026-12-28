/**
 * Single source for the facts the Privacy Policy and Terms of Use depend on.
 *
 * CONTACT_EMAIL must be a mailbox someone actually reads: Apple reviewers and
 * parents (COPPA requests) use it. Change it here and both pages follow.
 * Bump LAST_UPDATED whenever either policy's wording changes.
 */

export const OPERATOR_NAME = "Findamine";
/**
 * The company legally responsible for the app (the data controller and the
 * party to the Terms of Use), decision D1.
 */
export const OPERATOR_LEGAL_NAME = "Agentic Learning LLC";
/** What OPERATOR_LEGAL_NAME is, in the words the legal pages use. */
export const OPERATOR_LEGAL_FORM = "a Utah limited liability company";
export const SITE_DOMAIN = "findamine.app";
export const CONTACT_EMAIL = "support@findamine.app";
/** Postal address and phone for COPPA contact (owner decision 2026-12-03). */
export const MAILING_ADDRESS = "292 W Isabel Ln, Provo, UT 84604";
export const CONTACT_PHONE = "801-674-5159";
/** The US state whose law governs the Terms of Use. */
export const GOVERNING_STATE = "Utah";
/**
 * ISO date (YYYY-MM-DD) the policies were last changed. It is also
 * TERMS_VERSION, so it is the version every acceptance records. The owner
 * decided on 2026-12-03 to ship these terms without an attorney review (D20
 * changed).
 */
export const LAST_UPDATED = "2026-12-04";

export const PRIVACY_PATH = "/privacy";
export const TERMS_PATH = "/terms";
export const COMPLIANCE_PATH = "/compliance";
export const MISSION_PATH = "/mission";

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
 * acceptance is older than this version sees one sheet with a short "what
 * changed" list and a checkbox on their next visit. Child accounts never see
 * it. Null keeps the sheet off. The new terms turn it on for their own
 * version.
 */
export const TERMS_REACCEPT_REQUIRED_VERSION: string | null = TERMS_VERSION;
/** The short "what changed" list on the re-acceptance sheet. */
export const TERMS_CHANGE_SUMMARY: readonly string[] = [
  "Findamine is now run by Agentic Learning LLC, a Utah company.",
  "A new section, \"Your safety and the risks you accept\", lists the risks of going to real places.",
  "Adults agree not to sue us over injury or loss from playing, even if we were careless. This does not cover gross negligence, recklessness or harm we cause on purpose.",
  "Our total liability to you is limited to $100, except where the law does not allow a limit.",
  "Hunt creators have clear rules about where stops can go. Parents and teachers agree to supervise children.",
  "Utah law applies. Before you sue, give us 30 days to try to fix the problem. Any lawsuit goes to a Utah court.",
];

/**
 * The terms sections the per-hunt briefing and the publish checklist link to.
 * The terms page builds these sections' ids and titles from these constants,
 * so a link can never point at a section that is not there.
 */
export const TERMS_SAFETY_ANCHOR = "#risk";
export const TERMS_SAFETY_SECTION_TITLE = "Your safety and the risks you accept";
export const TERMS_CREATOR_ANCHOR = "#creator-rules";
export const TERMS_CREATOR_SECTION_TITLE = "Rules for hunt creators";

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
