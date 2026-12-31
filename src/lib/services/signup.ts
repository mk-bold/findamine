import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/constants/legal";
import { minorBindingMetadata, termsBindingForAccount } from "@/lib/legal/age-assurance";
import type { LegalAcceptanceInput } from "@/lib/legal/records";
import { assertCleanText } from "@/lib/moderation/guard";
import { isAppUserAgent } from "@/lib/native/user-agent";
import { enrollParticipant } from "@/lib/services/enrollment";
import { redeemReferral } from "@/lib/services/referral";
import { bandForUser } from "@/lib/utils/age-band";
import { ApiError } from "@/lib/utils/api-auth";
import { NON_PARTICIPANT_DEFAULTS_KEY, nonParticipantDefaults } from "@/lib/utils/non-participant-defaults";
import {
  resolveSelfRegisterRole,
  resolveSignupAgreement,
  resolveSignupDisplayName,
  resolveSignupFullName,
  type SelfRegisterRole,
} from "@/lib/utils/registration";

/**
 * The sign-up rules every self-made account goes through, whichever way the
 * person signs in: used by the email route (POST /api/v1/auth/register) and
 * the social one (POST /api/v1/auth/complete-signup).
 */

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** What a valid sign-up form said. */
export interface SignupDetails {
  role: SelfRegisterRole;
  displayName: string | null;
  /** Stored as metadata.real_name. Always null for a teen. */
  fullName: string | null;
  dateOfBirth: string | null;
  ageConfirmedAdult: boolean;
  platform: "app" | "web";
}

/** Logged whenever an agreement could not be stored, so a missing record is never silent. */
export const RECORD_FAILED_TAG = "legal.acceptance_record_failed";

/** Check a sign-up form and return what it said. Throws ApiError; writes nothing. */
export function readSignupDetails(body: Record<string, unknown>, userAgent: string | null): SignupDetails {
  const { date_of_birth: rawDateOfBirth } = body;
  // Validate DOB if provided for any role. Only text: a number would pass as a
  // date here and then fail, or mean something else, when it is stored.
  if (rawDateOfBirth && typeof rawDateOfBirth !== "string") {
    throw new ApiError(400, "Invalid date of birth");
  }
  const dateOfBirth = typeof rawDateOfBirth === "string" && rawDateOfBirth ? rawDateOfBirth : null;
  if (dateOfBirth) {
    const dob = new Date(dateOfBirth);
    if (isNaN(dob.getTime())) {
      throw new ApiError(400, "Invalid date of birth");
    }
    if (dob.getTime() > Date.now()) {
      throw new ApiError(400, "Date of birth cannot be in the future");
    }
  }

  // Teens confirm they are 13+, adults 18+. A date of birth is optional
  // (App Store 5.1.1(v)); if one is sent it is still checked.
  const resolved = resolveSelfRegisterRole(body.role, { ageConfirmed: body.age_confirmed, dateOfBirth });
  if (!resolved.ok) {
    throw new ApiError(resolved.status, resolved.message);
  }
  const role = resolved.role;
  // The clickwrap (D2): the Terms and Privacy box, and for parent, teacher and
  // creator sign-ups the 18-or-older confirmation.
  const agreement = resolveSignupAgreement(role, {
    acceptTerms: body.accept_terms,
    adultConfirmed: body.adult_confirmed,
  });
  if (!agreement.ok) {
    throw new ApiError(400, agreement.message);
  }
  const displayName = resolveSignupDisplayName(body.display_name);
  if (!displayName.ok) {
    throw new ApiError(400, displayName.message);
  }
  assertCleanText(displayName.value, { role, label: "That display name" });
  // Full name (stored as metadata.real_name): required for adult roles, never
  // taken from a teen. Private data, so it is not run through moderation,
  // matching the profile route.
  const fullName = resolveSignupFullName(role, body.full_name);
  if (!fullName.ok) {
    throw new ApiError(400, fullName.message);
  }

  return {
    role,
    displayName: displayName.value,
    fullName: fullName.value,
    dateOfBirth,
    ageConfirmedAdult: agreement.ageConfirmedAdult,
    platform: isAppUserAgent(userAgent) ? "app" : "web",
  };
}

/**
 * The sign-up clickwrap records (decision D2): the Terms of Use and the
 * Privacy Policy, method "signup". A teen's record also says whether the
 * agreement can bind under the app-store law (D21). A brand-new account has
 * no store age signal yet, so the decision rests on the role and the date.
 */
export function signupAcceptances(
  userId: string,
  role: string,
  agreement: Pick<SignupDetails, "ageConfirmedAdult" | "platform">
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

/**
 * The `users` row for a new account.
 *
 * Starts with the private-leaning privacy map, not an empty one: an empty map
 * is enforced as "everyone", and until now the (app) layout only wrote this
 * map on the person's first page load. Stamped as a default, so enrollment
 * (now or later, after consent) still gives a participant their assigned
 * condition, exactly as it would replace an empty map.
 */
export function signupProfileRow(
  authUserId: string,
  email: string,
  details: SignupDetails,
  extraMetadata: Record<string, unknown> = {}
) {
  return {
    auth_id: authUserId,
    email,
    display_name: details.displayName,
    role: details.role,
    date_of_birth: details.dateOfBirth,
    profile_visibility: nonParticipantDefaults(bandForUser(null, details.role)),
    metadata: {
      ...(details.fullName ? { real_name: details.fullName } : {}),
      [NON_PARTICIPANT_DEFAULTS_KEY]: new Date().toISOString(),
      ...extraMetadata,
    },
  };
}

/**
 * What happens once an account exists: the adult age band, study enrollment
 * and the referral code. Returns whether the code applied, or undefined when
 * none was sent.
 */
export async function startNewAccount(
  supabase: ServiceClient,
  userId: string,
  role: string,
  referralCode: unknown
): Promise<boolean | undefined> {
  // Adult players get the adult age band (themes, privacy defaults, export).
  if (role === "adult") {
    await supabase.from("user_profiles").upsert({ user_id: userId, age_band: "adult" }, { onConflict: "user_id" });
  }

  // Assign treatment + enroll at signup (idempotent; never throws). The (app)
  // layout re-runs this on first authenticated load as a safety net.
  await enrollParticipant(userId);

  // Optional: if the user arrived via a referral link, link them to the recruiter.
  // A bad code never fails registration, but the person is told it didn't apply.
  if (!referralCode || typeof referralCode !== "string") return undefined;
  const redeemed = await redeemReferral(userId, referralCode);
  return redeemed?.ok === true;
}
