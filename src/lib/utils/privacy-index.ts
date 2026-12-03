/**
 * Privacy restrictiveness index (Workstream A / Tasks A3–A4).
 *
 * Mean restrictiveness across the 8 profile fields:
 *   0 = fully public (every field "everyone")
 *   1 = fully private (every field "nobody")
 *
 * Unset fields resolve exactly as enforcement resolves them (resolveFieldLevel in
 * privacy.ts): "everyone" (0), except HIDDEN_WHEN_UNSET fields such as the full
 * name, which are "nobody" (1). This keeps the measured index consistent with the
 * visibility a viewer actually experiences.
 *
 * Pure + deterministic — unit tested without a database.
 */

import { PROFILE_FIELD_KEYS, resolveFieldLevel, type VisibilityLevel } from "@/lib/utils/privacy";

const RESTRICTIVENESS: Record<VisibilityLevel, number> = {
  everyone: 0,
  class: 1 / 3,
  team: 2 / 3,
  nobody: 1,
};

export function computePrivacyIndex(visibility: Record<string, string> | undefined): number {
  const vis = visibility || {};
  let sum = 0;
  for (const key of PROFILE_FIELD_KEYS) {
    sum += RESTRICTIVENESS[resolveFieldLevel(vis, null, undefined, key) as VisibilityLevel];
  }
  return sum / PROFILE_FIELD_KEYS.length;
}
