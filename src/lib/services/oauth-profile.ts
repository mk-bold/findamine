import type { User } from "@supabase/supabase-js";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import {
  NON_PARTICIPANT_DEFAULTS_KEY,
  nonParticipantDefaults,
} from "@/lib/utils/non-participant-defaults";
import { bandForUser } from "@/lib/utils/age-band";
import { logger } from "@/lib/utils/logger";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** Server-side allowlist of verified owner emails auto-recognized as `admin`. */
const AUTO_ADMIN_EMAILS = new Set(["mark.keith@gmail.com"]);

export function isAutoAdminUser(authUser: Pick<User, "email" | "email_confirmed_at" | "confirmed_at">): boolean {
  const email = (authUser.email ?? "").trim().toLowerCase();
  if (!email || !AUTO_ADMIN_EMAILS.has(email)) return false;
  return Boolean(authUser.email_confirmed_at || authUser.confirmed_at);
}

/**
 * Ensures every OAuth-authenticated `auth.users` record has a corresponding
 * `public.users` profile row. When Supabase Automatic Identity Linking merges
 * a new OAuth provider into an existing verified-email account, the existing
 * `public.users` row (matched by `auth_id` or normalized `email`) is reused.
 */
export async function ensureOAuthUserProfile(
  supabase: ServiceClient,
  authUser: User
): Promise<{ id: string; deleted: boolean }> {
  const shouldBeAdmin = isAutoAdminUser(authUser);

  const { data: byAuthId } = await supabase
    .from("users")
    .select("id, role, deleted_at")
    .eq("auth_id", authUser.id)
    .maybeSingle();

  if (byAuthId) {
    if (shouldBeAdmin && !byAuthId.deleted_at && byAuthId.role !== "admin") {
      await supabase
        .from("users")
        .update({ role: "admin" })
        .eq("id", byAuthId.id);
    }
    return { id: byAuthId.id as string, deleted: Boolean(byAuthId.deleted_at) };
  }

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
      return { id: byEmail.id as string, deleted: false };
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
      return { id: raced.id as string, deleted: Boolean(raced.deleted_at) };
    }
    logger.error("oauth.profile_provision_failed", {
      authUserId: authUser.id,
      error: error.message,
    });
    throw error;
  }

  return { id: inserted.id as string, deleted: false };
}
