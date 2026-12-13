import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { assertCleanText } from "@/lib/moderation/guard";
import { emailRateLimitKey, registerEmailLimiter, registerIpLimiter } from "@/lib/utils/rate-limit";
import { withLogging } from "@/lib/utils/with-logging";
import { botGuard } from "@/lib/utils/bot-guard";
import { trackEvent } from "@/lib/utils/track-event";
import { enrollParticipant } from "@/lib/services/enrollment";
import { redeemReferral } from "@/lib/services/referral";
import {
  isPlausibleEmail,
  normalizeEmail,
  resolveSelfRegisterRole,
  resolveSignupAgreement,
  resolveSignupFullName,
  wasCreatedDuringRequest,
  type SelfRegisterRole,
} from "@/lib/utils/registration";
import { logger } from "@/lib/utils/logger";
import { isLongEnoughPassword, PASSWORD_TOO_SHORT_MESSAGE } from "@/lib/auth/password-rules";
import { requireHuman, TURNSTILE_TOKEN_FIELD } from "@/lib/bot/turnstile";
import { recordLegalAcceptances, type LegalAcceptanceInput } from "@/lib/legal/records";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/constants/legal";
import { minorBindingMetadata, termsBindingForAccount } from "@/lib/legal/age-assurance";
import {
  buildAuthConfirmUrl,
  resolveSiteUrl,
  safeNextPath,
  sendVerificationEmail,
} from "@/lib/services/auth-emails";
import { isAppUserAgent } from "@/lib/native/user-agent";
import { bandForUser } from "@/lib/utils/age-band";
import {
  NON_PARTICIPANT_DEFAULTS_KEY,
  nonParticipantDefaults,
} from "@/lib/utils/non-participant-defaults";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

const EMAIL_FAILED_MESSAGE = "We couldn't send your confirmation email. Please try again in a few minutes.";

async function findProfileByAuthId(supabase: ServiceClient, authUserId: string) {
  return supabase
    .from("users")
    .select("id, display_name, role, deleted_at")
    .eq("auth_id", authUserId)
    .maybeSingle();
}

/** What the sign-up form's ticked boxes agreed to, at today's versions. */
interface SignupAgreement {
  ageConfirmedAdult: boolean;
  platform: "app" | "web";
}

/**
 * The sign-up clickwrap records (decision D2): the Terms of Use and the
 * Privacy Policy, method "signup". A teen's record also says whether the
 * agreement can bind under the app-store law (D21). A brand-new account has
 * no store age signal yet, so the decision rests on the role and the date.
 */
function signupAcceptances(
  userId: string,
  role: string,
  agreement: SignupAgreement
): LegalAcceptanceInput[] {
  const metadata = {
    role,
    platform: agreement.platform,
    ...minorBindingMetadata(termsBindingForAccount(role, null)),
  };
  // A re-send can reach an older account stored under a minor role: never
  // record an adult confirmation against it.
  const ageConfirmedAdult = agreement.ageConfirmedAdult && role !== "teen" && role !== "child";
  return [
    { userId, document: "terms", version: TERMS_VERSION, method: "signup", ageConfirmedAdult, metadata },
    { userId, document: "privacy", version: PRIVACY_VERSION, method: "signup", ageConfirmedAdult, metadata },
  ];
}

/** Logged whenever an agreement could not be stored, so a missing record is never silent. */
const RECORD_FAILED_TAG = "legal.acceptance_record_failed";

/**
 * The address already belongs to an account that never confirmed its email
 * (generateLink handed back that user with a fresh token). Nothing is created
 * or deleted: the person just gets a new confirmation link.
 */
async function resendToExistingAccount(
  supabase: ServiceClient,
  profile: { id: string; display_name: string | null; role: string | null; deleted_at: string | null },
  agreement: SignupAgreement & { role: SelfRegisterRole },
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
      signupAcceptances(profile.id, profile.role ?? agreement.role, agreement)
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
  const { password, display_name, role, date_of_birth, age_confirmed } = body;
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

  // Validate DOB if provided for any role
  if (date_of_birth) {
    const dob = new Date(date_of_birth);
    if (isNaN(dob.getTime())) {
      throw new ApiError(400, "Invalid date of birth");
    }
    if (dob.getTime() > Date.now()) {
      throw new ApiError(400, "Date of birth cannot be in the future");
    }
  }

  // Teens confirm they are 13+, adults 18+. A date of birth is optional
  // (App Store 5.1.1(v)); if one is sent it is still checked.
  const resolved = resolveSelfRegisterRole(role, {
    ageConfirmed: age_confirmed,
    dateOfBirth: date_of_birth,
  });
  if (!resolved.ok) {
    throw new ApiError(resolved.status, resolved.message);
  }
  const userRole = resolved.role;
  // The clickwrap (D2): the Terms and Privacy box, and for parent, teacher and
  // creator sign-ups the 18-or-older confirmation. Checked before anything is
  // created.
  const agreementCheck = resolveSignupAgreement(userRole, {
    acceptTerms: body.accept_terms,
    adultConfirmed: body.adult_confirmed,
  });
  if (!agreementCheck.ok) {
    throw new ApiError(400, agreementCheck.message);
  }
  const agreement = {
    role: userRole,
    ageConfirmedAdult: agreementCheck.ageConfirmedAdult,
    platform: isAppUserAgent(request.headers.get("user-agent")) ? ("app" as const) : ("web" as const),
  };
  if (typeof display_name === "string") {
    assertCleanText(display_name, { role: userRole, label: "That display name" });
  }
  // Full name (stored as metadata.real_name): required for adult roles, never
  // taken from a teen. Private data, so it is not run through moderation,
  // matching the profile route.
  const fullName = resolveSignupFullName(userRole, body.full_name);
  if (!fullName.ok) {
    throw new ApiError(400, fullName.message);
  }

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
    agreement.platform === "app"
  );
  // The same token as a typed code, for people signing up in the phone app
  // (an emailed link opens in Safari, outside the app's session).
  const code = link.properties.email_otp;

  const { data: existingProfile } = await findProfileByAuthId(supabase, authUserId);
  if (existingProfile) {
    return resendToExistingAccount(supabase, existingProfile, agreement, email, confirmUrl, code);
  }

  // Start with the private-leaning privacy map, not an empty one: an empty map
  // is enforced as "everyone", and until now the (app) layout only wrote this
  // map on the person's first page load. Stamped as a default, so enrollment
  // below (or later, after consent) still gives a participant their assigned
  // condition, exactly as it would replace an empty map.
  const { data: user, error: userError } = await supabase
    .from("users")
    .insert({
      auth_id: authUserId,
      email,
      display_name: display_name || null,
      role: userRole,
      date_of_birth: date_of_birth || null,
      profile_visibility: nonParticipantDefaults(bandForUser(null, userRole)),
      metadata: {
        ...(fullName.value ? { real_name: fullName.value } : {}),
        [NON_PARTICIPANT_DEFAULTS_KEY]: new Date().toISOString(),
      },
    })
    .select()
    .single();

  if (userError) {
    // A parallel submit of the same form may have won the insert. If a profile
    // now points at this auth user, deleting the auth user would cascade to it.
    const { data: racedProfile, error: lookupError } = await findProfileByAuthId(supabase, authUserId);
    if (racedProfile) {
      return resendToExistingAccount(supabase, racedProfile, agreement, email, confirmUrl, code);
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
    await recordLegalAcceptances(supabase, signupAcceptances(user.id, userRole, agreement));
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
    displayName: display_name || null,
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

  // Adult players get the adult age band (themes, privacy defaults, export).
  if (userRole === "adult") {
    await supabase
      .from("user_profiles")
      .upsert({ user_id: user.id, age_band: "adult" }, { onConflict: "user_id" });
  }

  // Assign treatment + enroll at signup (idempotent; never throws). The (app)
  // layout re-runs this on first authenticated load as a safety net.
  await enrollParticipant(user.id);

  // Optional: if the user arrived via a referral link, link them to the recruiter.
  // A bad code never fails registration, but the person is told it didn't apply.
  let referralApplied: boolean | undefined;
  if (body.referral_code && typeof body.referral_code === "string") {
    const redeemed = await redeemReferral(user.id, body.referral_code);
    referralApplied = redeemed?.ok === true;
  }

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
