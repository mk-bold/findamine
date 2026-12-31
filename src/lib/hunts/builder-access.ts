/**
 * The one server-side check for hunt building. Every route that creates or
 * changes a hunt, its stops, or the places, challenges and primers they use
 * calls requireHuntBuilder; src/__tests__/hunt-builder-guard.test.ts fails
 * when one doesn't. The rule is in builder-rules.ts.
 *
 * The grant is read on every call and never cached, so revoking access takes
 * effect on the person's next request.
 */
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { logger } from "@/lib/utils/logger";
import { decideBuilderAccess, isBuilderGrantable, type BuilderAccess } from "./builder-rules";

export const BUILDER_ACCESS_REQUIRED_MESSAGE =
  "Hunt building is invite-only right now. Open Create a hunt to enter an invite code.";
export const BUILDER_ACCESS_REVOKED_MESSAGE =
  "Your hunt building access has been turned off. You can still view, unpublish and delete your hunts.";
export const BUILDER_ACCESS_UNAVAILABLE_MESSAGE =
  "We couldn't check your hunt building access. Please try again in a moment.";

interface BuilderUser {
  id: string;
  role: string;
}

/** This person's access right now. Never throws: a failed lookup is logged and gives no access. */
export async function getHuntBuilderAccess(user: BuilderUser | null | undefined): Promise<BuilderAccess> {
  // Staff, teens and children are decided by role alone: no lookup.
  if (!user || !isBuilderGrantable(user.role)) return decideBuilderAccess(user?.role, null);
  try {
    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from("hunt_builder_grants")
      .select("revoked_at")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return decideBuilderAccess(user.role, data as { revoked_at: string | null } | null);
  } catch (err) {
    logger.error("hunt_builder.access_lookup_failed", {
      userId: user.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return { canBuild: false, reason: "unavailable" };
  }
}

/**
 * The signed-in user, once they are known to have hunt building access.
 * Throws 401 when signed out, 403 without access, and 503 when access could
 * not be checked.
 *
 *   const user = await requireHuntBuilder(await getAuthUser(request));
 */
export async function requireHuntBuilder<T extends BuilderUser>(user: T | null): Promise<T> {
  if (!user) throw new ApiError(401, "Not authenticated");
  const access = await getHuntBuilderAccess(user);
  if (access.canBuild) return user;
  if (access.reason === "unavailable") throw new ApiError(503, BUILDER_ACCESS_UNAVAILABLE_MESSAGE);
  if (access.reason === "revoked") throw new ApiError(403, BUILDER_ACCESS_REVOKED_MESSAGE);
  if (access.reason === "ineligible") throw new ApiError(403, "Forbidden");
  throw new ApiError(403, BUILDER_ACCESS_REQUIRED_MESSAGE);
}
