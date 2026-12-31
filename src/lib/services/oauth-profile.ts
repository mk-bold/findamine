import type { User } from "@supabase/supabase-js";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import {
  NON_PARTICIPANT_DEFAULTS_KEY,
  nonParticipantDefaults,
} from "@/lib/utils/non-participant-defaults";
import { bandForUser } from "@/lib/utils/age-band";
import { logger } from "@/lib/utils/logger";
import { isConsumerOAuthProvider } from "@/lib/auth/oauth-providers";
import { socialSignUpEnabled } from "@/lib/auth/sign-in-settings";
import { deleteAuthUser } from "@/lib/services/account-deletion";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** Server-side allowlist of verified owner emails auto-recognized as `admin`. */
const AUTO_ADMIN_EMAILS = new Set(["mark.keith@gmail.com"]);

export function isAutoAdminUser(authUser: Pick<User, "email" | "email_confirmed_at" | "confirmed_at">): boolean {
  const email = (authUser.email ?? "").trim().toLowerCase();
  if (!email || !AUTO_ADMIN_EMAILS.has(email)) return false;
  return Boolean(authUser.email_confirmed_at || authUser.confirmed_at);
}

export type OAuthProfileResult =
  | { status: "ready"; id: string }
  | { status: "deleted" }
  /** Nobody has an account for this sign-in, and new ones need an email sign-up. */
  | { status: "signup_closed" };

/**
 * Removes the sign-in Supabase made for someone who has no Findamine account.
 * Left behind, it would hold their email address, and signing up by email
 * would answer "an account with this email already exists".
 *
 * Only a sign-in made of nothing but consumer providers and with no profile
 * row at all (live or closed) is removed: deleting an auth user also deletes
 * the profile that points at it.
 */
export async function discardUnusedSocialSignIn(supabase: ServiceClient, authUserId: string): Promise<boolean> {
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

  return deleteAuthUser(supabase, authUserId);
}

/**
 * The Findamine profile for someone who just signed in with a provider. When
 * Supabase Automatic Identity Linking merges a new OAuth provider into an
 * existing verified-email account, the existing `public.users` row is reused.
 * Someone with no profile gets one only while social sign-up is on
 * (socialSignUpEnabled). Throws if the profile can't be read or written.
 */
export async function ensureOAuthUserProfile(
  supabase: ServiceClient,
  authUser: User
): Promise<OAuthProfileResult> {
  const shouldBeAdmin = isAutoAdminUser(authUser);

  const { data: byAuthId, error: lookupError } = await supabase
    .from("users")
    .select("id, role, deleted_at")
    .eq("auth_id", authUser.id)
    .maybeSingle();
  // A failed read must not look like "no account yet".
  if (lookupError) {
    logger.error("oauth.profile_lookup_failed", { authUserId: authUser.id, error: lookupError.message });
    throw new Error("Could not read the profile for this sign-in");
  }

  if (byAuthId) {
    if (shouldBeAdmin && !byAuthId.deleted_at && byAuthId.role !== "admin") {
      await supabase
        .from("users")
        .update({ role: "admin" })
        .eq("id", byAuthId.id);
    }
    return byAuthId.deleted_at ? { status: "deleted" } : { status: "ready", id: byAuthId.id as string };
  }

  if (!socialSignUpEnabled()) return { status: "signup_closed" };

  const normalizedEmail = (authUser.email ?? "").trim().toLowerCase();
  if (normalizedEmail) {
    const { data: byEmail } = await supabase
      .from("users")
      .select("id, auth_id, role, deleted_at")
      .eq("email", normalizedEmail)
      .is("deleted_at", null)
      .maybeSingle();

    if (byEmail) {
      const updates: Record<string, string> = {};
      if (!byEmail.auth_id) updates.auth_id = authUser.id;
      if (shouldBeAdmin && byEmail.role !== "admin") updates.role = "admin";
      if (Object.keys(updates).length > 0) {
        await supabase
          .from("users")
          .update(updates)
          .eq("id", byEmail.id);
      }
      return { status: "ready", id: byEmail.id as string };
    }
  }

  const meta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
  const rawName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    null;
  const fallbackDisplay = normalizedEmail ? normalizedEmail.split("@")[0].slice(0, 40) : "Explorer";
  const displayName = (rawName || fallbackDisplay).slice(0, 60);
  const provider =
    typeof authUser.app_metadata?.provider === "string"
      ? authUser.app_metadata.provider
      : "oauth";

  const { data: inserted, error } = await supabase
    .from("users")
    .insert({
      auth_id: authUser.id,
      email: normalizedEmail || `${authUser.id}@oauth.findamine.app`,
      display_name: displayName,
      role: shouldBeAdmin ? "admin" : "adult",
      profile_visibility: nonParticipantDefaults(bandForUser(null, "adult")),
      metadata: {
        ...(rawName ? { real_name: rawName } : {}),
        [NON_PARTICIPANT_DEFAULTS_KEY]: new Date().toISOString(),
        oauth_provider: provider,
      },
    })
    .select("id")
    .single();

  if (error) {
    // Handle concurrent callback race by re-reading by auth_id.
    const { data: raced } = await supabase
      .from("users")
      .select("id, deleted_at")
      .eq("auth_id", authUser.id)
      .maybeSingle();
    if (raced) {
      return raced.deleted_at ? { status: "deleted" } : { status: "ready", id: raced.id as string };
    }
    logger.error("oauth.profile_provision_failed", {
      authUserId: authUser.id,
      error: error.message,
    });
    throw error;
  }

  return { status: "ready", id: inserted.id as string };
}
