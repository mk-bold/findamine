import { NextRequest } from "next/server";
import { ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { authEmailIpLimiter, authEmailLimiter, emailRateLimitKey } from "@/lib/utils/rate-limit";
import { isPlausibleEmail, normalizeEmail } from "@/lib/utils/registration";
import { withLogging } from "@/lib/utils/with-logging";
import { botGuard } from "@/lib/utils/bot-guard";
import { logger } from "@/lib/utils/logger";
import { runAfter } from "@/lib/utils/run-after";
import { safeNextPath } from "@/lib/utils/safe-next-path";
import { resolveSiteUrl } from "@/lib/services/auth-emails";
import { sendEmailSignIn } from "@/lib/services/email-sign-in";
import { emailSignInEnabled } from "@/lib/auth/sign-in-settings";
import { isAppUserAgent } from "@/lib/native/user-agent";
import { requireHuman, TURNSTILE_TOKEN_FIELD } from "@/lib/bot/turnstile";

const GENERIC_RESPONSE = { message: "If there is an account for that address, a sign-in code is on its way." };

/**
 * "Email me a sign-in code" on the sign-in page.
 *
 * The answer is the same whether or not the address has an account, and it is
 * sent before the account is looked up, so neither its words nor its timing
 * show who has one. The code is typed into the sign-in page. The link in the
 * same email goes to /api/auth/confirm like every other emailed link.
 *
 * Order: the per-address limit comes after the "are you a person" check, so a
 * script with no token cannot use up someone's three emails.
 */
export const POST = withLogging("POST /api/v1/auth/email-sign-in", async (request: NextRequest) => {
  if (!emailSignInEnabled()) throw new ApiError(404, "Not found");
  assertTrustedOrigin(request);

  const blocked = await botGuard(request);
  if (blocked) return blocked;

  await authEmailIpLimiter.check(request);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = normalizeEmail(body?.email);
  if (!email || !isPlausibleEmail(email)) throw new ApiError(400, "Enter your email address.");

  await requireHuman(request, body?.[TURNSTILE_TOKEN_FIELD], "email_sign_in");
  // Keyed on the inbox being mailed; applies whether or not an account exists.
  await authEmailLimiter.checkKey(`signin:${emailRateLimitKey(email)}`);

  const siteUrl = resolveSiteUrl(request.nextUrl.origin);
  const next = safeNextPath(typeof body?.next === "string" ? body.next : null, "/dashboard");
  const fromApp = isAppUserAgent(request.headers.get("user-agent"));

  runAfter("email_sign_in", async () => {
    const outcome = await sendEmailSignIn({ email, siteUrl, next, fromApp });
    // The outcome only. No address.
    const log = outcome === "link_failed" || outcome === "email_failed" || outcome === "account_changed" ? logger.error : logger.info;
    log("auth.email_sign_in", { outcome, fromApp });
  });

  return Response.json(GENERIC_RESPONSE);
});
