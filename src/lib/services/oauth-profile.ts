import type { User } from "@supabase/supabase-js";
import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { isConsumerOAuthProvider } from "@/lib/auth/oauth-providers";
import { socialSignUpEnabled } from "@/lib/auth/sign-in-settings";
import { needsSignupCompletion } from "@/lib/auth/signup-completion";
import { deleteAuthUser } from "@/lib/services/account-deletion";
import { logger } from "@/lib/utils/logger";
import { escapeLikePattern, normalizeEmail } from "@/lib/utils/registration";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** Server-side allowlist of verified owner emails auto-recognized as `admin`. */
const AUTO_ADMIN_EMAILS = new Set(["mark.keith@gmail.com"]);

export function isAutoAdminUser(authUser: Pick<User, "email" | "email_confirmed_at" | "confirmed_at">): boolean {
  const email = (authUser.email ?? "").trim().toLowerCase();
  if (!email || !AUTO_ADMIN_EMAILS.has(email)) return false;
  return Boolean(authUser.email_confirmed_at || authUser.confirmed_at);
}

/** Give a listed owner the admin role on their finished account. Does nothing for anyone else. */
export async function promoteOwner(supabase: ServiceClient, authUser: User, userId: string): Promise<void> {
  if (!isAutoAdminUser(authUser)) return;
  const { error } = await supabase.from("users").update({ role: "admin" }).eq("id", userId);
  if (error) logger.error("oauth.owner_promotion_failed", { userId, error: error.message });
}

/** An account that has a row but never answered the sign-up questions. */
export interface UnfinishedProfile {
  id: string;
  role: string;
  status?: string | null;
  date_of_birth?: string | null;
  display_name?: string | null;
  metadata: Record<string, unknown>;
}

export type SocialSignIn =
  /** A finished account, or one that never needed this step. */
  | { status: "ready"; id: string }
  | { status: "deleted" }
  /** Has a row, but must finish signing up before it can be used. */
  | { status: "incomplete"; profile: UnfinishedProfile }
  /** Nobody yet: gets a row only when the sign-up step succeeds. */
  | { status: "new"; email: string; provider: string }
  /** No account, and new ones need an email sign-up. */
  | { status: "signup_closed" }
  /** The provider gave no email address it has confirmed. */
  | { status: "email_unverified" }
  /** Another Findamine account already uses the address. */
  | { status: "email_in_use" };

/**
 * The address this sign-in has proved it owns, or null. Both have to agree:
 * Supabase marks the address confirmed, and a social identity on the same user
 * says the provider verified that same address. user_metadata is never read
 * for this, because the person can edit it themselves.
 */
export function verifiedProviderEmail(authUser: User): string | null {
  const email = normalizeEmail(authUser.email);
  if (!email || !authUser.email_confirmed_at) return null;
  const proved = (authUser.identities ?? []).some(
    ({ provider, identity_data: data }) =>
      isConsumerOAuthProvider(provider) &&
      normalizeEmail(data?.email) === email &&
      (data?.email_verified === true || data?.email_verified === "true")
  );
  return proved ? email : null;
}

/**
 * Removes the sign-in Supabase made for someone who has no Findamine account.
 * Left behind, it would hold their email address, and signing up by email
 * would answer "an account with this email already exists".
 *
 * Only a sign-in made of nothing but consumer providers and with no profile
 * row at all (live or closed) is removed: deleting an auth user also deletes
 * the profile that points at it. Never throws; returns whether it is gone.
 */
export async function discardUnusedSocialSignIn(supabase: ServiceClient, authUserId: string): Promise<boolean> {
  try {
    const { data: found, error: lookupError } = await supabase.auth.admin.getUserById(authUserId);
    const identities = found?.user?.identities ?? [];
    if (lookupError || identities.length === 0) return false;
    if (!identities.every((identity) => isConsumerOAuthProvider(identity.provider))) return false;

    const { data: profile, error } = await supabase
      .from("users")
      .select("id")
      .eq("auth_id", authUserId)
      .maybeSingle();
    if (error || profile) return false;

    return await deleteAuthUser(supabase, authUserId);
  } catch (error) {
    logger.error("oauth.discard_failed", { authUserId, error: error instanceof Error ? error.message : String(error) });
    return false;
  }
}

/**
 * Where a signed-in person stands. Only reads: a new person gets no `users`
 * row here, so until the sign-up step succeeds there is nothing for the rest
 * of the app to mistake for an account.
 *
 * Accounts are matched by auth id only. When someone with an email account
 * uses a provider with the same verified address, Supabase links the two under
 * one auth id, so that lookup already finds them. A row that merely has the
 * same address is never attached to a sign-in.
 *
 * Throws if the database can't be read, so a failure never looks like "new".
 */
export async function resolveSocialSignIn(supabase: ServiceClient, authUser: User): Promise<SocialSignIn> {
  const { data: row, error } = await supabase
    .from("users")
    .select("id, role, status, date_of_birth, display_name, metadata, deleted_at")
    .eq("auth_id", authUser.id)
    .maybeSingle();
  if (error) {
    logger.error("oauth.profile_lookup_failed", { authUserId: authUser.id, error: error.message });
    throw new Error("Could not read the profile for this sign-in");
  }

  if (row) {
    if (row.deleted_at) return { status: "deleted" };
    if (!needsSignupCompletion(row.metadata)) return { status: "ready", id: row.id as string };
    return { status: "incomplete", profile: row as UnfinishedProfile };
  }

  const social = (authUser.identities ?? []).find((identity) => isConsumerOAuthProvider(identity.provider));
  if (!social || !socialSignUpEnabled()) return { status: "signup_closed" };

  const email = verifiedProviderEmail(authUser);
  if (!email) return { status: "email_unverified" };

  const { data: sameEmail, error: emailError } = await supabase
    .from("users")
    .select("id")
    .ilike("email", escapeLikePattern(email))
    .limit(1)
    .maybeSingle();
  if (emailError) {
    logger.error("oauth.email_lookup_failed", { authUserId: authUser.id, error: emailError.message });
    throw new Error("Could not check the address for this sign-in");
  }
  if (sameEmail) return { status: "email_in_use" };

  return { status: "new", email, provider: social.provider };
}
