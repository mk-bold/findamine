/**
 * General app feedback (public.app_feedback, migration 095): "something's
 * broken", ideas, questions, and the "How was this hunt?" thumbs after a hunt.
 * Anyone can send it, signed in or not, from /feedback. Admins read it at
 * /admin/feedback.
 *
 * Not the same as teacher-to-student feedback (/api/v1/feedback) or content
 * and unsafe-stop reports (/api/v1/reports): those stay as they are.
 *
 * The values and limits below match the table's CHECK constraints.
 */

import { ageInYears } from "@/lib/utils/registration";
import { CONTACT_EMAIL } from "@/lib/constants/legal";

/** Kinds a person picks on the form. */
export const FEEDBACK_TYPES = ["broken", "idea", "question", "other"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const FEEDBACK_TOPICS = ["hunt", "clues", "enjoyment", "accessibility", "navigation", "other"] as const;
export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number];
export const FEEDBACK_TOPIC_LABELS: Record<FeedbackTopic, string> = {
  hunt: "The hunt", clues: "Clues and challenges", enjoyment: "Enjoyment",
  accessibility: "Accessibility", navigation: "Directions and navigation", other: "Something else",
};

/** Every kind the table holds: the form's four plus the end-of-hunt thumbs. */
export const FEEDBACK_KINDS = [...FEEDBACK_TYPES, "hunt_rating"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_TYPE_LABELS: Record<FeedbackType, string> = {
  broken: "Something's broken",
  idea: "Idea",
  question: "Question",
  other: "Other",
};

export const FEEDBACK_KIND_LABELS: Record<FeedbackKind, string> = {
  ...FEEDBACK_TYPE_LABELS,
  hunt_rating: "Hunt rating",
};

export const FEEDBACK_STATUSES = ["new", "seen", "fixed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  new: "New",
  seen: "Seen",
  fixed: "Fixed",
};

export const FEEDBACK_LIMITS = {
  message: 2000,
  ratingComment: 500,
  path: 200,
  appVersion: 40,
  userAgent: 300,
  commit: 40,
} as const;

export const FEEDBACK_PATH = "/feedback";

/** Where the feedback form lives. Exported for tests. */
export const APP_FEEDBACK_TABLE = "app_feedback";

export function isFeedbackType(value: unknown): value is FeedbackType {
  return typeof value === "string" && (FEEDBACK_TYPES as readonly string[]).includes(value);
}

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return typeof value === "string" && (FEEDBACK_KINDS as readonly string[]).includes(value);
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return typeof value === "string" && (FEEDBACK_STATUSES as readonly string[]).includes(value);
}

/**
 * Only the path of a page, never its query or hash (a reset link or a
 * consent link carries a token there). Anything that is not a site path
 * becomes null.
 */
export function cleanPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.split(/[?#]/)[0].trim();
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (!/^[A-Za-z0-9/_\-.~%]*$/.test(path)) return null;
  return path.slice(0, FEEDBACK_LIMITS.path);
}

/** Link to the feedback form, prefilled with a type and the page it came from. */
export function feedbackHref(opts: { type?: FeedbackType; from?: string | null } = {}): string {
  const params = new URLSearchParams();
  if (opts.type) params.set("type", opts.type);
  const from = cleanPath(opts.from);
  if (from && from !== FEEDBACK_PATH) params.set("from", from);
  const query = params.toString();
  return query ? `${FEEDBACK_PATH}?${query}` : FEEDBACK_PATH;
}

/**
 * May the form offer "You can contact me"? Never to a signed-out visitor (we
 * would have no way to reach them without asking for an address) and never
 * to a child: not to a child account, not to the two younger age bands, and
 * not to anyone whose date of birth puts them under 13.
 */
export function mayOfferContact(
  user: { role: string | null | undefined; effective_band?: string | null; date_of_birth?: string | null } | null
): boolean {
  if (!user?.role) return false;
  if (user.role === "child") return false;
  if (user.effective_band === "primary" || user.effective_band === "intermediate") return false;
  if (user.date_of_birth) {
    const age = ageInYears(user.date_of_birth);
    if (!Number.isFinite(age) || age < 13) return false;
  }
  return true;
}

/** Non-personal facts about where the feedback came from. */
export interface FeedbackContext {
  path: string | null;
  /** "web" in a browser, "ios" or "android" inside the app. */
  platform: "web" | "ios" | "android";
  in_app: boolean;
  app_version: string | null;
  user_agent: string | null;
  commit: string | null;
  role: string | null;
  topics?: FeedbackTopic[];
}

export type ValidatedFeedback =
  | {
      kind: FeedbackType;
      message: string;
      rating: null;
      huntId: null;
      wantsContact: boolean;
      isSafety: boolean;
      topics: FeedbackTopic[];
      path: string | null;
      platform: FeedbackContext["platform"];
      appVersion: string | null;
    }
  | {
      kind: "hunt_rating";
      message: string | null;
      rating: 1 | -1;
      huntId: string;
      wantsContact: false;
      isSafety: false;
      path: string | null;
      platform: FeedbackContext["platform"];
      appVersion: string | null;
    };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function platformOf(value: unknown): FeedbackContext["platform"] {
  return value === "ios" || value === "android" ? value : "web";
}

function appVersionOf(value: unknown): string | null {
  const v = text(value);
  if (!v) return null;
  return v.replace(/[^\w .+()\-]/g, "").slice(0, FEEDBACK_LIMITS.appVersion) || null;
}

/** Check a submitted body. Error messages are shown to the person as written. */
export function validateAppFeedback(
  body: Record<string, unknown>
): { ok: true; value: ValidatedFeedback } | { ok: false; error: string } {
  const path = cleanPath(body.path);
  const platform = platformOf(body.platform);
  const appVersion = appVersionOf(body.app_version);

  if (body.type === "hunt_rating") {
    const rating = body.rating;
    if (rating !== 1 && rating !== -1 && rating !== "up" && rating !== "down") {
      return { ok: false, error: "Pick thumbs up or thumbs down." };
    }
    const huntId = text(body.hunt_id);
    if (!UUID_RE.test(huntId)) return { ok: false, error: "We couldn't tell which hunt this was." };
    const message = text(body.message);
    if (message.length > FEEDBACK_LIMITS.ratingComment) {
      return { ok: false, error: `Please keep it under ${FEEDBACK_LIMITS.ratingComment} characters.` };
    }
    return {
      ok: true,
      value: {
        kind: "hunt_rating",
        message: message || null,
        rating: rating === 1 || rating === "up" ? 1 : -1,
        huntId: huntId.toLowerCase(),
        wantsContact: false,
        isSafety: false,
        path,
        platform,
        appVersion,
      },
    };
  }

  if (!isFeedbackType(body.type)) return { ok: false, error: "Pick what kind of feedback this is." };
  if (body.topics !== undefined && (!Array.isArray(body.topics) || body.topics.length > FEEDBACK_TOPICS.length || body.topics.some((value) => typeof value !== "string" || !(FEEDBACK_TOPICS as readonly string[]).includes(value)))) {
    return { ok: false, error: "Please choose the topics shown on the form." };
  }
  const topics = [...new Set((body.topics ?? []) as FeedbackTopic[])];
  const message = text(body.message);
  if (!message) return { ok: false, error: "Please tell us a little about it." };
  if (message.length > FEEDBACK_LIMITS.message) {
    return { ok: false, error: `Please keep it under ${FEEDBACK_LIMITS.message} characters.` };
  }
  return {
    ok: true,
    value: {
      kind: body.type,
      message,
      rating: null,
      huntId: null,
      wantsContact: body.contact_ok === true,
      isSafety: body.is_safety === true,
      topics,
      path,
      platform,
      appVersion,
    },
  };
}

/** The deployed commit, short. Server side only. */
export function deploymentCommit(env: Record<string, string | undefined> = process.env): string | null {
  const sha = env.VERCEL_GIT_COMMIT_SHA || env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || "";
  return /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 12) : null;
}

/** Shown until migration 095 is applied (and if the table ever goes missing). */
export const FEEDBACK_NOT_READY = `We can't take feedback here just yet. Please try again later, or email us at ${CONTACT_EMAIL}.`;

/** Postgres "no such table" and PostgREST "table not in schema cache". */
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

export function isMissingTableError(error: { code?: string } | null | undefined): boolean {
  return !!error?.code && MISSING_TABLE.has(error.code);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

/**
 * Support alert for feedback flagged "This is about safety". Carries only
 * non-personal context and links straight to /admin/moderation/safety.
 */
export function buildSafetyFeedbackAlertEmail(
  item: { id: string; path: string | null; platform: string; appVersion: string | null; commit: string | null },
  siteUrl: string
): { subject: string; html: string } {
  const rows: [string, string][] = [
    ["Page", item.path ?? "unknown"],
    ["Where", item.platform === "web" ? "Browser" : `App (${item.platform})`],
    ["App version", item.appVersion ?? "unknown"],
    ["Build", item.commit ?? "unknown"],
  ];
  const link = `${siteUrl}/admin/moderation/safety`;
  return {
    subject: "Findamine: new safety feedback",
    html: [
      "<p>Someone checked \"This is about safety\" on a feedback form.</p>",
      "<ul>",
      ...rows.map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`),
      "</ul>",
      `<p><a href="${escapeHtml(link)}">Open the safety queue</a></p>`,
    ].join(""),
  };
}

/**
 * The support alert for a new "Something's broken" item. It carries where the
 * problem happened, not who sent it or what they wrote: those stay in
 * /admin/feedback, behind the admin sign-in.
 */
export function buildBrokenAlertEmail(
  item: { id: string; path: string | null; platform: string; appVersion: string | null; commit: string | null },
  siteUrl: string
): { subject: string; html: string } {
  const rows: [string, string][] = [
    ["Page", item.path ?? "unknown"],
    ["Where", item.platform === "web" ? "Browser" : `App (${item.platform})`],
    ["App version", item.appVersion ?? "unknown"],
    ["Build", item.commit ?? "unknown"],
  ];
  const link = `${siteUrl}/admin/feedback?type=broken`;
  return {
    subject: "Findamine: someone says something's broken",
    html: [
      "<p>Someone sent a \"Something's broken\" report.</p>",
      "<ul>",
      ...rows.map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`),
      "</ul>",
      `<p><a href="${escapeHtml(link)}">Read it in the feedback list</a></p>`,
    ].join(""),
  };
}
