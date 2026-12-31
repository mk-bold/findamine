/**
 * Who may use groups (issue #57): adults only, and nobody who is in a running
 * study (see study-pause.ts).
 *
 * The roles are an allowlist, so a role added later is kept out until someone
 * decides it belongs. They are every role that only adults hold: sign-up asks
 * adult, parent, teacher and hunt_creator accounts to confirm they are 18 or
 * older, and admin and researcher are given to staff. child and teen are not
 * on it. A birth date or age band that says under 18 overrules the role.
 *
 * private.is_group_adult (migration 105) is the same rule in the database.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import type { UserRole } from "@/lib/types/enums";
import { ApiError } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { ageInYears } from "@/lib/utils/registration";
import { GROUPS_STUDY_MESSAGE } from "./invite-rules";
import { pausedByStudy } from "./study-pause";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

export const GROUP_ROLES_ALLOWED: readonly UserRole[] = [
  "adult",
  "parent",
  "teacher",
  "hunt_creator",
  "admin",
  "researcher",
];

const MINOR_BANDS: readonly string[] = ["primary", "intermediate", "teen"];
const ADULT_AGE = 18;

export const GROUPS_ADULTS_ONLY_MESSAGE = "Groups are only available to adult accounts.";

export interface GroupEligibilitySubject {
  role: string | null | undefined;
  effective_band?: string | null;
  date_of_birth?: string | null;
}

export function canUseGroups(subject: GroupEligibilitySubject, now: number = Date.now()): boolean {
  if (!(GROUP_ROLES_ALLOWED as readonly string[]).includes(subject.role ?? "")) return false;
  if (subject.effective_band && MINOR_BANDS.includes(subject.effective_band)) return false;
  // NaN (an unreadable date) fails the comparison, so it counts as under 18.
  return !subject.date_of_birth || ageInYears(subject.date_of_birth, now) >= ADULT_AGE;
}

/** Throw 403 unless the signed-in account may use groups. */
export async function assertCanUseGroups(
  supabase: ServiceClient,
  user: { id: string; role: string; effective_band?: string | null }
): Promise<void> {
  // Role and band are already loaded; most refusals need no query.
  if (!canUseGroups(user)) throw new ApiError(403, GROUPS_ADULTS_ONLY_MESSAGE);
  const { data, error } = await supabase
    .from("users")
    .select("date_of_birth")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !data) throw internalError("groups.eligibility", error);
  if (!canUseGroups({ ...user, date_of_birth: data.date_of_birth as string | null })) {
    throw new ApiError(403, GROUPS_ADULTS_ONLY_MESSAGE);
  }
  if ((await pausedByStudy(supabase, [user.id])).size > 0) throw new ApiError(403, GROUPS_STUDY_MESSAGE);
}
