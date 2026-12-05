import { NextRequest, after } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { errorResponse, getAuthUser, ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { appFeedbackAnonLimiter, appFeedbackLimiter, getClientIp, hashIp } from "@/lib/utils/rate-limit";
import { internalError } from "@/lib/utils/internal-error";
import { isAppUserAgent } from "@/lib/native/user-agent";
import { logger } from "@/lib/utils/logger";
import { sendEmail } from "@/lib/services/email";
import { CONTACT_EMAIL } from "@/lib/constants/legal";
import {
  APP_FEEDBACK_TABLE,
  FEEDBACK_NOT_READY,
  FEEDBACK_LIMITS,
  buildBrokenAlertEmail,
  buildSafetyFeedbackAlertEmail,
  deploymentCommit,
  isMissingTableError,
  mayOfferContact,
  validateAppFeedback,
  type FeedbackContext,
} from "@/lib/feedback/app-feedback";

const ROUTE = "/api/v1/app-feedback";
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://findamine.app";

/**
 * POST /api/v1/app-feedback (public: signed in or not).
 *
 * Body: { type: "broken" | "idea" | "question" | "other", message, contact_ok?,
 *         path?, platform?, app_version?, website? }
 *    or { type: "hunt_rating", rating: 1 | -1 | "up" | "down", hunt_id, message?, path?, ... }
 *   website: a honeypot people never see. When it is filled in, the reply is
 *   the same but nothing is stored.
 * → 201 { received: true }
 *
 * A hunt rating needs a sign-in. "You can contact me" is kept only for a
 * signed-in account that may be asked (never a child: mayOfferContact).
 * Limits: 10 per hour per signed-in user, 5 per hour per hashed IP without
 * sign-in, plus the trusted-origin check and the table's length limits.
 * A "Something's broken" item emails support (CONTACT_EMAIL) with where it
 * happened, never who sent it or what they wrote; a failed email never fails
 * the submission.
 */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (user) {
      await appFeedbackLimiter.check(request, user.id);
    } else {
      await appFeedbackAnonLimiter.checkKey(`app-feedback:${hashIp(getClientIp(request))}`);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new ApiError(400, "Please fill in the form and try again.");
    }

    const reply = () => Response.json({ received: true }, { status: 201 });
    if (typeof body.website === "string" && body.website.trim() !== "") return reply();

    const checked = validateAppFeedback(body);
    if (!checked.ok) throw new ApiError(400, checked.error);
    const item = checked.value;
    if (item.kind === "hunt_rating" && !user) throw new ApiError(401, "Please sign in to rate a hunt.");

    const userAgent = request.headers.get("user-agent");
    const inApp = item.platform !== "web" || isAppUserAgent(userAgent);
    const commit = deploymentCommit();
    const context: FeedbackContext = {
      path: item.path,
      platform: item.platform,
      in_app: inApp,
      app_version: item.appVersion,
      user_agent: userAgent ? userAgent.slice(0, FEEDBACK_LIMITS.userAgent) : null,
      commit,
      role: user?.role ?? null,
      topics: item.kind === "hunt_rating" ? [] : item.topics,
    };
    const contactOk = item.wantsContact && mayOfferContact(user ? await contactSubject(user) : null);

    const supabase = await createSupabaseServiceClient();
    const row = {
      kind: item.kind,
      message: item.message,
      rating: item.rating,
      hunt_id: item.huntId,
      user_id: user?.id ?? null,
      contact_ok: contactOk,
      is_safety: item.isSafety,
      context,
      status: "new",
    };
    let { data, error } = await supabase.from(APP_FEEDBACK_TABLE).insert(row).select("id").single();
    if (error?.code === "42703") {
      // Migration 096 not applied yet: insert without is_safety, preserving flag in context.
      const { is_safety: _drop, ...fallbackRow } = row;
      void _drop;
      ({ data, error } = await supabase
        .from(APP_FEEDBACK_TABLE)
        .insert({ ...fallbackRow, context: item.isSafety ? { ...context, is_safety: true } : context })
        .select("id")
        .single());
    }
    if (error || !data) {
      if (isMissingTableError(error)) {
        logger.error("app_feedback.table_missing", { code: error?.code });
        throw new ApiError(503, FEEDBACK_NOT_READY);
      }
      // A hunt id that isn't a hunt (foreign key).
      if (error?.code === "23503") throw new ApiError(400, "We couldn't find that hunt.");
      throw internalError(ROUTE, error, "We couldn't send that. Please try again.");
    }

    if (item.isSafety || item.kind === "broken") {
      const id = (data as { id: string }).id;
      after(() =>
        notifySupport(
          { id, path: item.path, platform: item.platform, appVersion: item.appVersion, commit },
          item.isSafety
        )
      );
    }
    return reply();
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * The age facts mayOfferContact needs. getAuthUser carries the role and band;
 * the date of birth is read only when someone asks to be contacted.
 */
async function contactSubject(user: { id: string; role: string; effective_band: string | null }) {
  let dateOfBirth: string | null = null;
  try {
    const supabase = await createSupabaseServiceClient();
    const { data } = await supabase.from("users").select("date_of_birth").eq("id", user.id).maybeSingle();
    dateOfBirth = (data as { date_of_birth?: string | null } | null)?.date_of_birth ?? null;
  } catch {
    dateOfBirth = null;
  }
  return { role: user.role, effective_band: user.effective_band, date_of_birth: dateOfBirth };
}

/** Never throws: the feedback is already saved. */
async function notifySupport(
  item: Parameters<typeof buildBrokenAlertEmail>[0],
  isSafety: boolean
): Promise<void> {
  try {
    const email = isSafety ? buildSafetyFeedbackAlertEmail(item, SITE_URL) : buildBrokenAlertEmail(item, SITE_URL);
    const result = await sendEmail({ to: CONTACT_EMAIL, ...email });
    if (!result.success) logger.error("app_feedback.alert_failed", { error: result.error });
  } catch (err) {
    logger.error("app_feedback.alert_failed", { error: err instanceof Error ? err.message : String(err) });
  }
}
