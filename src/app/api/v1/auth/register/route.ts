import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { emailRateLimitKey, registerEmailLimiter, registerIpLimiter } from "@/lib/utils/rate-limit";
import { withLogging } from "@/lib/utils/with-logging";
import { botGuard } from "@/lib/utils/bot-guard";
import {
  RECORD_FAILED_TAG,
  readSignupDetails,
  signupAcceptances,
  signupProfileRow,
  startNewAccount,
  type SignupDetails,
} from "@/lib/services/signup";
import { isPlausibleEmail, normalizeEmail, wasCreatedDuringRequest } from "@/lib/utils/registration";
import { logger } from "@/lib/utils/logger";
import { isLongEnoughPassword, PASSWORD_TOO_SHORT_MESSAGE } from "@/lib/auth/password-rules";
import { requireHuman, TURNSTILE_TOKEN_FIELD } from "@/lib/bot/turnstile";
import { recordLegalAcceptances } from "@/lib/legal/records";
import {
  buildAuthConfirmUrl,
  resolveSiteUrl,
  safeNextPath,
  sendVerificationEmail,
} from "@/lib/services/auth-emails";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

const EMAIL_FAILED_MESSAGE = "We couldn't send your confirmation email. Please try again in a few minutes.";

async function findProfileByAuthId(supabase: ServiceClient, authUserId: string) {
  return supabase
    .from("users")
    .select("id, display_name, role, deleted_at")
    .eq("auth_id", authUserId)
    .maybeSingle();
}

/**
 * The address already belongs to an account that never confirmed its email
 * (generateLink handed back that user with a fresh token). Nothing is created
 * or deleted: the person just gets a new confirmation link.
 */
async function resendToExistingAccount(
  supabase: ServiceClient,
  profile: { id: string; display_name: string | null; role: string | null; deleted_at: string | null },
  details: SignupDetails,
  email: string,
  confirmUrl: string,
  code: string
): Promise<Response> {
  if (profile.deleted_at) {
    throw new ApiError(409, "An account with this email already exists");
  }
  // The person ticked the boxes again on this submit, so record it. The
  // account was created (and its first agreement recorded) by an earlier
  // submit, so a failure here is logged and the link still goes out.
  try {
    await recordLegalAcceptances(
      supabase,
      signupAcceptances(profile.id, profile.role ?? details.role, details)
    );
  } catch (err) {
    logger.error(RECORD_FAILED_TAG, {
      flow: "signup_resend",
      userId: profile.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  const sent = await sendVerificationEmail({ to: email, displayName: profile.display_name, confirmUrl, code });
  if (!sent.success) {
    logger.error("auth.register.resend_email_failed", { error: sent.error });
    throw new ApiError(503, EMAIL_FAILED_MESSAGE);
  }
  return Response.json({
    resent: true,
    message:
      "You already started signing up with this email, so we've re-sent your confirmation link. The password you chose the first time still applies.",
  });
}

export const POST = withLogging("POST /api/v1/auth/register", async (request: NextRequest) => {
  const blocked = await botGuard(request);
  if (blocked) return blocked;

  const requestStartedAt = Date.now();
  await registerIpLimiter.check(request);
  const body = await request.json();
  const { password } = body;
  const email = normalizeEmail(body.email);

  if (!email || !password) {
    throw new ApiError(400, "Email and password are required");
  }
  if (!isPlausibleEmail(email)) {
    throw new ApiError(400, "Please enter a valid email address");
  }
  if (!isLongEnoughPassword(password)) {
    throw new ApiError(400, PASSWORD_TOO_SHORT_MESSAGE);
  }

  // Role, age, agreement and names: the rules every way of signing up shares.
  // Checked before anything is created.
  const details = readSignupDetails(body, request.headers.get("user-agent"));

  // Resolve before creating anything so a misconfigured deploy leaves no orphans.
  const siteUrl = resolveSiteUrl(request.nextUrl.origin);
  const supabase = await createSupabaseServiceClient();
  // The "are you a person" check (off unless its keys are set). After the
  // form is valid, so a typo does not use up the visitor's one-time token, and
  // before the inbox limit, so a script with no token cannot spend it.
  await requireHuman(request, body[TURNSTILE_TOKEN_FIELD], "signup");
  // Counted only once the form is valid: from here on every attempt can put a
  // message in this inbox, whoever is asking.
  await registerEmailLimiter.checkKey(emailRateLimitKey(email));

  // generateLink creates the unconfirmed auth user and returns its one-time
  // confirmation token without sending mail; we send the email ourselves.
  // For an address that signed up before but never confirmed, it returns that
  // EXISTING user (password untouched) with a fresh token instead of an error.
  const { data: link, error: authError } =
    await supabase.auth.admin.generateLink({ type: "signup", email, password });

  if (authError) {
    if (authError.code === "email_exists" || authError.message.includes("already")) {
      throw new ApiError(409, "An account with this email already exists. Try signing in instead.");
    }
    logger.error("auth.register.link_failed", { error: authError.message });
    throw new ApiError(400, "We couldn't create your account. Please check your details and try again.");
  }

  const authUserId = link.user.id;
  // Only an auth user created by THIS request may be rolled back below.
  const createdNow = wasCreatedDuringRequest(link.user.created_at, requestStartedAt);
  const confirmUrl = buildAuthConfirmUrl(
    siteUrl,
    link.properties.hashed_token,
    "signup",
    safeNextPath(typeof body.next === "string" ? body.next : null, "/dashboard"),
    authUserId,
    details.platform === "app"
  );
  // The same token as a typed code, for people signing up in the phone app
  // (an emailed link opens in Safari, outside the app's session).
  const code = link.properties.email_otp;

  const { data: existingProfile } = await findProfileByAuthId(supabase, authUserId);
  if (existingProfile) {
    return resendToExistingAccount(supabase, existingProfile, details, email, confirmUrl, code);
  }

  const { data: user, error: userError } = await supabase
    .from("users")
    .insert(signupProfileRow(authUserId, email, details))
    .select()
    .single();

  if (userError) {
    // A parallel submit of the same form may have won the insert. If a profile
    // now points at this auth user, deleting the auth user would cascade to it.
    const { data: racedProfile, error: lookupError } = await findProfileByAuthId(supabase, authUserId);
    if (racedProfile) {
      return resendToExistingAccount(supabase, racedProfile, details, email, confirmUrl, code);
    }
    logger.error("auth.register.profile_failed", { code: userError.code, error: userError.message });
    if (createdNow && !lookupError) {
      await supabase.auth.admin.deleteUser(authUserId);
    }
    if (userError.code === "23505") {
      throw new ApiError(409, "An account with this email already exists. Try signing in instead.");
    }
    throw new ApiError(500, "We couldn't finish creating your account. Please try again.");
  }

  // Record the clickwrap before the account can be confirmed. An account must
  // never exist without the record of what its owner agreed to, so if the
  // record cannot be written, undo what this request created (as for a failed
  // email below) and ask the person to try again. The delete cascades to any
  // agreement rows. Logged with a fixed tag either way.
  try {
    await recordLegalAcceptances(supabase, signupAcceptances(user.id, details.role, details));
  } catch (err) {
    logger.error(RECORD_FAILED_TAG, {
      flow: "signup",
      userId: user.id,
      rolledBack: true,
      error: err instanceof Error ? err.message : String(err),
    });
    await supabase.from("users").delete().eq("id", user.id);
    if (createdNow) {
      await supabase.auth.admin.deleteUser(authUserId);
    }
    throw new ApiError(500, "We couldn't finish creating your account. Please try again.");
  }

  const sent = await sendVerificationEmail({
    to: email,
    displayName: details.displayName,
    confirmUrl,
    code,
  });

  if (!sent.success) {
    // Without the email the account can never be confirmed; undo what this
    // request created so the person can simply try again.
    logger.error("auth.register.email_failed", { error: sent.error });
    await supabase.from("users").delete().eq("id", user.id);
    if (createdNow) {
      await supabase.auth.admin.deleteUser(authUserId);
    }
    throw new ApiError(503, EMAIL_FAILED_MESSAGE);
  }

  const referralApplied = await startNewAccount(supabase, user.id, details.role, body.referral_code);

  return Response.json(
    {
      user: {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        role: user.role,
      },
      message: "Account created. Check your email for a confirmation link and code.",
      ...(referralApplied === undefined ? {} : { referral_applied: referralApplied }),
    },
    { status: 201 }
  );
});

// Sign-up sends the confirmation email inside the request, with short
// retries when the email provider rate-limits a classroom signing up at once.
export const maxDuration = 30;
