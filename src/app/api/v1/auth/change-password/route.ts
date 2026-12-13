import { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ApiError, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { passwordChangeLimiter } from "@/lib/utils/rate-limit";
import { withLogging } from "@/lib/utils/with-logging";
import { logger } from "@/lib/utils/logger";
import { runAfter } from "@/lib/utils/run-after";
import { isLongEnoughPassword, PASSWORD_TOO_SHORT_MESSAGE } from "@/lib/auth/password-rules";
import {
  ADULT_MANAGED_PASSWORD_MESSAGE,
  COOKIE_SESSION_ONLY_MESSAGE,
  SAME_PASSWORD_MESSAGE,
  WEAK_PASSWORD_MESSAGE,
  WRONG_CURRENT_PASSWORD_MESSAGE,
  passwordIsAdultManaged,
  signInSettingsEnabled,
} from "@/lib/auth/sign-in-settings";
import { hasRealInbox, resolveSiteUrl, sendPasswordChangedEmail } from "@/lib/services/auth-emails";

const TOO_MANY_MESSAGE = "Too many attempts. Please wait a few minutes and try again.";
const BUSY_MESSAGE = "We couldn't change your password right now. Please try again in a moment.";

interface AuthErrorLike {
  code?: string;
  status?: number;
  name?: string;
}

function isRateLimited(error: AuthErrorLike): boolean {
  return error.status === 429 || (error.code ?? "").includes("rate_limit");
}

function isUnavailable(error: AuthErrorLike): boolean {
  return (
    error.name === "AuthRetryableFetchError" ||
    error.status === 0 ||
    (typeof error.status === "number" && error.status >= 500)
  );
}

/**
 * Change the password from Settings, without the reset email.
 *
 * The person types the password they have now and the one they want. The
 * server signs in again with the current one, on this browser's own session,
 * and only then sets the new one. Two things follow from doing it that way:
 *
 *   - the session that sets the password is seconds old, so the change still
 *     works if the project later requires a recent sign-in for it;
 *   - Supabase signs out every other session when a password changes, which
 *     leaves this browser signed in and every other device asking for the new
 *     password.
 *
 * The email address comes from the session, never from the request.
 *
 * Order: the form is checked first so a typo costs nothing, then the attempt
 * is counted, then the current password is tried. Each try is a guess at the
 * current password, so the count is what bounds guessing from a session
 * someone left open.
 */
export const POST = withLogging("POST /api/v1/auth/change-password", async (request: NextRequest) => {
  if (!signInSettingsEnabled()) throw new ApiError(404, "Not found");
  assertTrustedOrigin(request);
  if (request.headers.has("authorization")) throw new ApiError(400, COOKIE_SESSION_ONLY_MESSAGE);

  const user = await getAuthUser(request);
  if (!user) throw new ApiError(401, "Not authenticated");
  if (passwordIsAdultManaged(user.role)) throw new ApiError(403, ADULT_MANAGED_PASSWORD_MESSAGE);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const currentPassword = body?.current_password;
  const newPassword = body?.new_password;
  if (typeof currentPassword !== "string" || !currentPassword) {
    throw new ApiError(400, "Enter your current password.");
  }
  if (!isLongEnoughPassword(newPassword)) throw new ApiError(400, PASSWORD_TOO_SHORT_MESSAGE);
  if (newPassword === currentPassword) throw new ApiError(400, SAME_PASSWORD_MESSAGE);

  await passwordChangeLimiter.check(request, user.id);

  const supabase = await createSupabaseServerClient();
  // Asked of the auth server, not read from the token: a session that was
  // signed out elsewhere must not be able to change the password.
  const { data: session } = await supabase.auth.getUser();
  const email = session.user?.email;
  if (!session.user || session.user.id !== user.auth_id || !email) {
    throw new ApiError(401, "Not authenticated");
  }

  const { data: signedIn, error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  if (signInError) {
    if (isRateLimited(signInError)) throw new ApiError(429, TOO_MANY_MESSAGE);
    if (isUnavailable(signInError)) throw new ApiError(503, BUSY_MESSAGE);
    logger.info("auth.change_password.wrong_current", { userId: user.id });
    throw new ApiError(400, WRONG_CURRENT_PASSWORD_MESSAGE);
  }
  if (signedIn.user?.id !== user.auth_id) throw new ApiError(401, "Not authenticated");

  const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
  if (updateError) {
    if (updateError.code === "same_password") throw new ApiError(400, SAME_PASSWORD_MESSAGE);
    if (updateError.code === "weak_password") throw new ApiError(400, WEAK_PASSWORD_MESSAGE);
    if (isRateLimited(updateError)) throw new ApiError(429, TOO_MANY_MESSAGE);
    logger.warn("auth.change_password.update_failed", {
      userId: user.id,
      code: updateError.code ?? null,
      status: updateError.status ?? null,
    });
    throw new ApiError(isUnavailable(updateError) ? 503 : 400, BUSY_MESSAGE);
  }

  logger.info("auth.change_password.changed", { userId: user.id });

  // Tell the owner. If it wasn't them, this is how they find out.
  if (hasRealInbox(email)) {
    const siteUrl = resolveSiteUrl(new URL(request.url).origin);
    runAfter("password_changed_email", async () => {
      const sent = await sendPasswordChangedEmail({ to: email, siteUrl });
      if (!sent.success) logger.warn("auth.change_password.notice_not_sent", { userId: user.id });
    });
  }

  return Response.json({ changed: true });
});
