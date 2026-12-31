import { SIGNUP_COMPLETED_KEY, SOCIAL_PROVIDER_KEY } from "@/lib/auth/signup-completion";
import { recordLegalAcceptances } from "@/lib/legal/records";
import type { SocialSignIn, UnfinishedProfile } from "@/lib/services/oauth-profile";
import { RECORD_FAILED_TAG, signupAcceptances, signupProfileRow, type SignupDetails } from "@/lib/services/signup";
import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, isUsableAccountStatus } from "@/lib/utils/api-auth";
import { logger } from "@/lib/utils/logger";
import { nonParticipantDefaults } from "@/lib/utils/non-participant-defaults";
import { ageInYears, UNDER_13_REFUSAL } from "@/lib/utils/registration";
import { getParticipationStatus } from "@/lib/services/participant-conditions";
import { withdrawFromStudy } from "@/lib/services/study-withdrawal";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

const FAILED_MESSAGE = "We couldn't finish creating your account. Please try again.";
const NEEDS_HELP_MESSAGE =
  "This account needs help from our team before it can be set up. Please contact support.";
const STAFF_ROLES = ["admin", "researcher"];

function isYoungerThan(dateOfBirth: string | null | undefined, years: number): boolean {
  return Boolean(dateOfBirth) && ageInYears(dateOfBirth as string) < years;
}

/**
 * The date of birth to keep: the later of the stored and the new one, so this
 * step never makes anyone older than they already said. A teen never keeps an
 * 18-or-older date, because the age look follows the date before the role.
 */
function strictestDateOfBirth(stored: string | null | undefined, given: string | null, role: string): string | null {
  const [latest = null] = [stored, given]
    .filter((date): date is string => Boolean(date))
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
  return role === "teen" && latest && !isYoungerThan(latest, 18) ? null : latest;
}

/**
 * The role an older account ends up with. They all started as "adult"; one an
 * admin has since changed keeps that role, because the form can't offer it. An
 * answer of "teen" wins, except that staff have to ask for help. Nobody moves
 * the other way: a child, a teen, or someone whose stored date of birth is
 * under 18 can't answer as an adult, and a stored date under 13 ends it for
 * any answer, with the same neutral words the sign-up form uses.
 */
function roleForExisting(profile: UnfinishedProfile, chosen: string): string {
  const { role: current, date_of_birth: born } = profile;
  if (isYoungerThan(born, 13)) throw new ApiError(403, UNDER_13_REFUSAL);
  const isMinor = current === "child" || current === "teen" || isYoungerThan(born, 18);
  const refused =
    !isUsableAccountStatus(profile.status) ||
    current === "child" ||
    (chosen === "teen" ? STAFF_ROLES.includes(current) : isMinor);
  if (refused) throw new ApiError(403, NEEDS_HELP_MESSAGE);
  return chosen === "teen" || current === "adult" ? chosen : current;
}

/**
 * The study is for adults only, so an account that turns out to be a teen's
 * leaves it: no more study data, and the consent no longer stands.
 */
async function leaveResearch(supabase: ServiceClient, userId: string): Promise<void> {
  await withdrawFromStudy(supabase, userId);
  const { error } = await supabase
    .from("consent_records")
    .update({ revoked_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("consent_type", "research")
    .is("revoked_at", null);
  if (error) throw new Error(error.message);
  if ((await getParticipationStatus(userId, supabase)) === "participant") throw new Error("still enrolled");
}

/**
 * Move an existing account from adult to teen, ahead of the final write.
 * Throws if any part can't be stored, which leaves the account unfinished.
 */
async function becomeTeen(supabase: ServiceClient, profile: UnfinishedProfile): Promise<UnfinishedProfile> {
  try {
    await leaveResearch(supabase, profile.id);
    const { error: bandError } = await supabase
      .from("user_profiles")
      .upsert({ user_id: profile.id, age_band: "teen", age_band_override: null }, { onConflict: "user_id" });
    if (bandError) throw new Error(bandError.message);
    // Leaving the study stamps the metadata, so read it again.
    const { data, error } = await supabase.from("users").select("metadata").eq("id", profile.id).maybeSingle();
    if (error || !data) throw new Error(error?.message ?? "no row");
    return { ...profile, metadata: data.metadata as Record<string, unknown> };
  } catch (err) {
    logger.error("social_signup.teen_change_failed", {
      userId: profile.id,
      error: err instanceof Error ? err.message : String(err),
    });
    throw new ApiError(500, FAILED_MESSAGE);
  }
}

/** The changes that finish an account that already has a row. */
function finishedFields(profile: UnfinishedProfile, role: string, details: SignupDetails): Record<string, unknown> {
  const isTeen = role === "teen";
  const { real_name: oldName, ...metadata } = profile.metadata;
  const fullName = isTeen ? null : details.fullName ?? oldName;
  return {
    role,
    display_name: details.displayName,
    metadata: {
      ...metadata,
      // A teen's full name is never kept, wherever it came from.
      ...(fullName ? { real_name: fullName } : {}),
      [SIGNUP_COMPLETED_KEY]: new Date().toISOString(),
    },
    date_of_birth: strictestDateOfBirth(profile.date_of_birth, details.dateOfBirth, role),
    // Settings picked while the account counted as an adult don't carry over.
    ...(isTeen ? { profile_visibility: nonParticipantDefaults("teen") } : {}),
  };
}

/**
 * Finish a social sign-up: store the answers, record the agreement, and only
 * then mark the account finished. Until that last write the account is
 * unusable (needsSignupCompletion), so stopping at any point is safe and the
 * person can simply try again.
 */
export async function completeSignup(
  supabase: ServiceClient,
  authUserId: string,
  signIn: Extract<SocialSignIn, { status: "new" | "incomplete" }>,
  details: SignupDetails
): Promise<{ id: string; role: string }> {
  const isNew = signIn.status === "new";
  const profile = isNew ? await insertUnfinished(supabase, authUserId, signIn, details) : signIn.profile;
  const role = isNew ? details.role : roleForExisting(profile, details.role);

  try {
    await recordLegalAcceptances(supabase, signupAcceptances(profile.id, role, details));
  } catch (err) {
    logger.error(RECORD_FAILED_TAG, {
      flow: "social_signup",
      userId: profile.id,
      rolledBack: isNew,
      error: err instanceof Error ? err.message : String(err),
    });
    if (isNew) await supabase.from("users").delete().eq("id", profile.id);
    throw new ApiError(500, FAILED_MESSAGE);
  }

  const current = !isNew && role === "teen" ? await becomeTeen(supabase, profile) : profile;
  const { error } = await supabase
    .from("users")
    .update(finishedFields(current, role, details))
    .eq("id", profile.id);
  if (error) {
    logger.error("social_signup.finish_failed", { userId: profile.id, error: error.message });
    throw new ApiError(500, FAILED_MESSAGE);
  }
  return { id: profile.id, role };
}

async function insertUnfinished(
  supabase: ServiceClient,
  authUserId: string,
  signIn: Extract<SocialSignIn, { status: "new" }>,
  details: SignupDetails
): Promise<UnfinishedProfile> {
  const row = signupProfileRow(authUserId, signIn.email, details, { [SOCIAL_PROVIDER_KEY]: signIn.provider });
  const { data, error } = await supabase.from("users").insert(row).select("id").single();
  if (!error && data) return { id: data.id as string, role: row.role, date_of_birth: row.date_of_birth, metadata: row.metadata };
  if (error?.code === "23505") {
    // A second submit of the same form, or the address was taken just now.
    throw new ApiError(409, "This account is already being set up. Please reload the page.");
  }
  logger.error("social_signup.profile_failed", { code: error?.code, error: error?.message });
  throw new ApiError(500, FAILED_MESSAGE);
}
