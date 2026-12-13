import type { AgeBand } from "@/lib/themes/tokens";
import { ageInYears } from "@/lib/utils/registration";

const BANDS: readonly AgeBand[] = ["primary", "intermediate", "teen", "adult"];

/**
 * The band to use for a user. When a birth date is on file, birthdays
 * automatically advance the player's band (12 -> 13 teen/Pulse, 17 -> 18 adult/Field Guide)
 * even if the stored profile band hasn't been manually refreshed.
 */
export function bandForUser(
  storedBand: string | null | undefined,
  role: string | null | undefined,
  dateOfBirth?: string | null,
  now: number = Date.now(),
): AgeBand {
  if (dateOfBirth) {
    const age = ageInYears(dateOfBirth, now);
    if (Number.isFinite(age) && age >= 0) {
      if (age >= 18) return "adult";
      if (age >= 13) return "teen";
      return storedBand === "primary" ? "primary" : "intermediate";
    }
  }
  if (storedBand && (BANDS as readonly string[]).includes(storedBand)) return storedBand as AgeBand;
  if (role === "child") return "intermediate";
  if (role === "teen") return "teen";
  return "adult";
}
