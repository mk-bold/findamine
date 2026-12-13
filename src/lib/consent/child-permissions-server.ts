import type { SupabaseClient } from "@supabase/supabase-js";
import {
  childPhotoSharingEnabled,
  evaluateChildPermission,
  type ChildPermission,
  type ParentalConsentRecordLike,
  type PermissionDecision,
} from "@/lib/consent/child-permissions";

/**
 * Loads this child's parental consent records and decides one permission.
 * Non-child accounts never touch the database. Any read error denies.
 */
export async function decideChildPermission(
  supabase: SupabaseClient,
  user: { id: string; role: string | null | undefined },
  permission: ChildPermission
): Promise<PermissionDecision> {
  const featureEnabled = childPhotoSharingEnabled();
  if (user.role !== "child" || !featureEnabled) {
    return evaluateChildPermission({ role: user.role, permission, featureEnabled, records: [] });
  }
  const { data, error } = await supabase
    .from("consent_records")
    .select("consent_type, granted, verified_at, revoked_at, metadata")
    .eq("consent_type", "parental")
    .eq("child_id", user.id);
  if (error) return { allowed: false, reason: "no_consent" };
  return evaluateChildPermission({
    role: user.role,
    permission,
    featureEnabled,
    records: (data ?? []) as ParentalConsentRecordLike[],
  });
}
